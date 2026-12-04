import { actions } from './blackjack.ts';
import { rouletteTableId } from './roulette.ts';
import type { Action } from './blackjack.ts';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import type { ErrorRequestHandler, Request } from 'express';
import { Server } from 'socket.io';
import { ApiError, Store, sessionSeconds } from './store.ts';
import type { Change } from './store.ts';

const digest = (value: string) => createHash('sha256').update(value).digest();
const cookie = 'fest_session';
const playerRoom = (id: string) => 'player:' + id;
const blackjackRoom = (id: string) => 'blackjack:' + id;
const rouletteRoom = 'roulette:' + rouletteTableId;

function sessionToken(request: IncomingMessage) {
  return /(?:^|;\s*)fest_session=([0-9a-f]{64})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];
}

type Options = { graceMs: number; origin?: string; secureCookies?: boolean; frontendDir?: string; adminToken?: string };

export function createGameServer(store: Store, options: Options) {
  const app = express();
  app.disable('x-powered-by');
  const server = createServer(app);
  const originAllowed = ({ headers }: IncomingMessage) => {
    if (headers['sec-fetch-site'] === 'cross-site') return false;
    if (!headers.origin) return true;
    try {
      const origin = new URL(headers.origin);
      return options.origin ? origin.origin === options.origin
        : ['http:', 'https:'].includes(origin.protocol) && origin.host === headers.host;
    } catch {
      return false;
    }
  };
  const io = new Server(server, {
    allowRequest: (request, callback) => callback(null, originAllowed(request)),
  });
  const adminDigest = options.adminToken ? digest(options.adminToken) : undefined;
  const actionBudget = new Map<string, { count: number; expires: number }>();
  const connections = new Map<string, number>();
  const recoveryDeadline = () => Date.now() + options.graceMs;
  store.recoverAfterRestart(recoveryDeadline());

  function publish(change: Change | undefined) {
    if (!change) return;
    io.emit('table:updated', { tableId: change.tableId });
    for (const id of change.players) io.to(playerRoom(id)).emit('wallet:updated');
    if (change.blackjack) {
      const room = io.sockets.adapter.rooms.get(blackjackRoom(change.tableId));
      for (const socketId of room ?? []) {
        const socket = io.sockets.sockets.get(socketId);
        if (!socket) continue;
        const player = store.auth(sessionToken(socket.request));
        const state = store.blackjack(change.tableId, player);
        socket.emit(change.blackjack.type, { ...change.blackjack, tableId: change.tableId, ...state });
      }
    }
    if (change.round) {
      const round = change.round;
      round.entries.forEach(({ card, nickname }, seat) => {
        if (card) io.emit('card_dealt', {
          tableId: change.tableId, roundId: round.id, seat, nickname, card, faceUp: true,
        });
      });
      io.emit('round:settled', { tableId: change.tableId, roundId: change.round.id });
      io.emit('leaderboard:updated');
    }
  }

  const blackjackTimer = setInterval(() => {
    try {
      store.advanceBlackjackTables(Date.now()).forEach(publish);
    } catch (error) {
      console.error('Blackjack progression failed', error);
    }
  }, 25);
  blackjackTimer.unref();

  function rouletteBalance(playerId: string, roundId: number) {
    const wallet = store.wallet(playerId);
    const room = io.to(playerRoom(playerId));
    room.emit('balance_update', { table_id: rouletteTableId, round_id: roundId, available: wallet.available, held: wallet.held });
    room.emit('wallet:updated');
  }

  function advanceRoulette() {
    const change = store.advanceRoulette(Date.now());
    if (!change) return;
    const { state, players } = change;
    const event = state.phase === 'spinning' ? 'spin_started' : state.phase === 'result' ? 'spin_result' : 'table_state';
    io.to(rouletteRoom).emit(event, state);
    for (const player of players) rouletteBalance(player, state.round_id);
    if (players.length) io.emit('leaderboard:updated');
  }

  advanceRoulette();
  const rouletteTimer = setInterval(() => {
    try {
      advanceRoulette();
    } catch (error) {
      console.error('Roulette progression failed', error);
    }
  }, 50);
  rouletteTimer.unref();

  const sweep = () => {
    const now = Date.now();
    for (const [player, window] of actionBudget) {
      if (window.expires <= now) actionBudget.delete(player);
    }
    try {
      store.recover(Date.now()).forEach(publish);
    } catch (error) {
      console.error('Seat recovery failed', error);
    }
  };
  sweep();
  const timer = setInterval(sweep, Math.max(25, Math.min(1000, options.graceMs)));
  timer.unref();

  io.on('connection', socket => {
    socket.on('roulette:subscribe', () => {
      void socket.join(rouletteRoom);
      socket.emit('table_state', store.rouletteSnapshot());
    });
    socket.on('roulette:unsubscribe', () => { void socket.leave(rouletteRoom); });
    socket.on('blackjack:subscribe', (tableId: unknown) => {
      if (typeof tableId !== 'string') return;
      const player = store.auth(sessionToken(socket.request));
      try {
        const state = store.blackjack(tableId, player);
        for (const room of socket.rooms) {
          if (room.startsWith('blackjack:')) void socket.leave(room);
        }
        void socket.join(blackjackRoom(tableId));
        socket.emit('table_state', { type: 'table_state', tableId, ...state });
      } catch (error) {
        if (!(error instanceof ApiError)) console.error('Blackjack subscription failed', error);
      }
    });
    socket.on('blackjack:unsubscribe', () => {
      for (const room of socket.rooms) {
        if (room.startsWith('blackjack:')) void socket.leave(room);
      }
    });
    const id = store.auth(sessionToken(socket.request));
    if (!id) return;
    store.presence(id, null);
    connections.set(id, (connections.get(id) ?? 0) + 1);
    void socket.join(playerRoom(id));
    socket.on('disconnect', () => {
      const remaining = (connections.get(id) ?? 1) - 1;
      if (remaining > 0) {
        connections.set(id, remaining);
      } else {
        connections.delete(id);
        store.presence(id, recoveryDeadline());
      }
    });
  });

  function requirePlayer(request: Request) {
    const id = store.auth(sessionToken(request));
    if (!id) throw new ApiError(401, 'SESSION_EXPIRED', 'Sign in to play.');
    return id;
  }

  function limitActions(player: string) {
    const now = Date.now();
    const window = actionBudget.get(player);
    if (!window || window.expires <= now) {
      actionBudget.set(player, { count: 1, expires: now + 10_000 });
    } else if (window.count >= 60) {
      throw new ApiError(429, 'RATE_LIMITED', 'Too many actions. Try again shortly.');
    } else {
      window.count++;
    }
  }

  function requestKey(req: Request, required = true) {
    const key = req.get('Idempotency-Key');
    if ((required || key !== undefined) && !/^[!-~]{1,128}$/.test(key ?? '')) {
      throw new ApiError(400, 'INVALID_IDEMPOTENCY_KEY', 'Send a valid Idempotency-Key header.');
    }
    return key;
  }

  function requireAdmin(req: Request) {
    if (!adminDigest) throw new ApiError(404, 'NOT_FOUND', 'This page could not be found.');
    const token = /^Bearer (.+)$/.exec(req.get('Authorization') ?? '')?.[1];
    if (!token || !timingSafeEqual(adminDigest, digest(token))) {
      throw new ApiError(401, 'ADMIN_REQUIRED', 'An admin token is required.');
    }
    limitActions('admin');
  }

  const api = express.Router();
  api.use((request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (request.method === 'POST' && !originAllowed(request)) {
      return next(new ApiError(403, 'INVALID_ORIGIN', 'Use the game site to make this request.'));
    }
    if (request.method === 'POST' && !request.is('application/json')) {
      return next(new ApiError(400, 'INVALID_BODY', 'Send a JSON request.'));
    }
    next();
  });
  api.use(express.json({ limit: '4kb' }));

  api.get('/roulette', (req, res) => {
    const state = store.rouletteSnapshot();
    const player = store.auth(sessionToken(req));
    res.json({ ...state, my_bets: player ? store.rouletteBets(player, state.round_id) : [] });
  });
  api.post('/roulette/bets', (req, res) => {
    const player = requirePlayer(req);
    limitActions(player);
    const key = requestKey(req)!;
    const { round_id: roundId, bet, wager } = req.body ?? {};
    if (!Number.isSafeInteger(roundId) || roundId < 1) {
      throw new ApiError(400, 'INVALID_ROULETTE_BET', 'A round ID and idempotency key are required.');
    }
    const receipt = store.placeRouletteBet(player, roundId, bet, wager, key);
    if (!receipt.replayed) rouletteBalance(player, roundId);
    res.status(receipt.replayed ? 200 : 201).json({ id: receipt.id, round_id: roundId });
  });

  api.get('/rounds/:id/verify', (req, res) => { res.json(store.verifyRound(req.params.id)); });
  api.post('/admin/wallets/top-up', (req, res) => {
    requireAdmin(req);
    const { nickname, chips } = req.body ?? {};
    if (typeof nickname !== 'string') throw new ApiError(400, 'INVALID_NICKNAME', 'Send a player nickname.');
    const { playerId, wallet } = store.topUp(nickname.trim().normalize('NFC'), chips, requestKey(req)!);
    io.to(playerRoom(playerId)).emit('wallet:updated');
    io.emit('leaderboard:updated');
    res.json(wallet);
  });
  api.post('/admin/tables/:id/close', (req, res) => {
    requireAdmin(req);
    const change = store.closeTable(req.params.id, requestKey(req)!);
    publish(change);
    if (change?.tableId === rouletteTableId) io.to(rouletteRoom).emit('table_state', store.rouletteSnapshot());
    res.sendStatus(204);
  });
  api.get('/me', (req, res) => { res.json(store.wallet(requirePlayer(req))); });
  api.get('/tables', (_req, res) => { res.json(store.tables()); });
  api.get('/tables/:id', (req, res) => { res.json(store.table(req.params.id)); });
  api.get('/tables/:id/blackjack', (req, res) => {
    res.json(store.blackjack(req.params.id, store.auth(sessionToken(req))));
  });
  api.post('/tables/:id/blackjack', (req, res) => {
    const player = requirePlayer(req);
    limitActions(player);
    const { roundId, version, action } = req.body ?? {};
    if (typeof roundId !== 'string' || !Number.isSafeInteger(version) || !actions.includes(action as Action)) {
      throw new ApiError(400, 'INVALID_ACTION', 'Choose a legal Blackjack action.');
    }
    publish(store.blackjackAction(player, req.params.id, roundId, version, action, requestKey(req)));
    res.sendStatus(204);
  });
  api.get('/display', (_req, res) => { res.json(store.display()); });
  api.post('/signup', (req, res) => {
    const existing = store.auth(sessionToken(req));
    if (existing) {
      res.json(store.wallet(existing));
      return;
    }
    const nickname = typeof req.body?.nickname === 'string' ? req.body.nickname.trim().normalize('NFC') : '';
    if (nickname.length < 2 || nickname.length > 18 || /[\u0000-\u001f\u007f]/u.test(nickname)) {
      throw new ApiError(400, 'INVALID_NICKNAME', 'Use 2–18 characters.');
    }
    const { token, wallet } = store.signup(nickname);
    res.cookie(cookie, token, {
      httpOnly: true, sameSite: 'lax', secure: options.secureCookies, path: '/', maxAge: sessionSeconds * 1000,
    });
    io.emit('leaderboard:updated');
    res.status(201).json(wallet);
  });

  api.post('/tables/:id/join', (req, res) => {
    const id = requirePlayer(req);
    limitActions(id);
    publish(store.join(id, req.params.id, connections.has(id) ? null : recoveryDeadline(), requestKey(req, false)));
    res.sendStatus(204);
  });
  api.post('/tables/:id/leave', (req, res) => {
    const id = requirePlayer(req);
    limitActions(id);
    publish(store.leave(id, req.params.id, requestKey(req, false)));
    res.sendStatus(204);
  });
  api.post('/tables/:id/ready', (req, res) => {
    const id = requirePlayer(req);
    limitActions(id);
    const key = requestKey(req)!;
    if (typeof req.body?.ready !== 'boolean') {
      throw new ApiError(400, 'INVALID_READY', 'A ready state and idempotency key are required.');
    }
    publish(store.ready(id, req.params.id, req.body.ready, key));
    res.sendStatus(204);
  });
  api.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'This page could not be found.')));
  app.use('/api', api);

  if (options.frontendDir) {
    const index = resolve(options.frontendDir, 'index.html');
    if (existsSync(index)) {
      app.use(express.static(options.frontendDir));
      app.get('/{*route}', (_req, res) => { res.sendFile(index); });
    }
  }

  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) {
      res.status(error.status).json({ code: error.code, message: error.message });
    } else if (error.status === 400 || error.status === 413) {
      res.status(error.status).json({ code: 'INVALID_BODY', message: 'Send a valid request.' });
    } else {
      console.error(error);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Something went wrong. Try again.' });
    }
  };
  app.use(errors);

  return {
    server,
    io,
    async close() {
      clearInterval(timer);
      clearInterval(blackjackTimer);
      clearInterval(rouletteTimer);
      await io.close();
      store.db.close();
    },
  };
}
