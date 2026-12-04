import { fixtureRoulette } from './roulette';
import { actions, blackjackView, initialBlackjack, legalActions, needsShoe, shuffledShoe, stepBlackjack } from '../../backend/src/blackjack';
import type { Action, BlackjackState } from '../../backend/src/blackjack';
import { randomInt, randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Server } from 'socket.io';
import type { Plugin } from 'vite';
import type { Game, Round, Table, Wallet } from '../src/api';

const playerRoom = (token: string) => 'player:' + token;
const blackjackRoom = 'blackjack:blackjack';

function sessionToken(request: IncomingMessage) {
  return request.headers.cookie?.split(/;\s*/).find(cookie => cookie.startsWith('fest_fixture='))?.slice(13);
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  let data = '';
  for await (const chunk of request) {
    data += chunk;
    if (data.length > 4096) throw new Error('Request body too large');
  }
  const value: unknown = data ? JSON.parse(data) : {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid request');
  return value as Record<string, unknown>;
}

const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const deck = ['♠', '♥', '♦', '♣'].flatMap(suit => ranks.map(rank => ({ suit, rank })));

export function fixtures(): Plugin {
  const tables: Table[] = [
    { id: 'emerald', name: 'The Emerald', game: 'high-card', capacity: 4 },
    { id: 'double-six', name: 'Double Six', game: 'dice-duel', capacity: 2 },
    { id: 'velvet', name: 'The Velvet', game: 'high-card', capacity: 4 },
    { id: 'golden-roll', name: 'Golden Roll', game: 'dice-duel', capacity: 2 },
    { id: 'blackjack', name: 'The Green Room', game: 'blackjack', capacity: 4 },
  ].map(table => ({ ...table, game: table.game as Game, stake: table.game === 'blackjack' ? 50 : 25, seats: [], latestRound: null }));
  const players = new Map<string, Wallet>();
  const readyKeys = new Map<string, Set<string>>();
  let latestRound: Round | null = null;
  let blackjack: BlackjackState = initialBlackjack();
  const blackjackTable = tables.find(table => table.game === 'blackjack')!;

  return {
    name: 'fest-development-fixtures',
    configureServer(server) {
      if (!server.httpServer) return;
      const io = new Server(server.httpServer);
      const roulette = fixtureRoulette(io, players, sessionToken);
      server.httpServer.on('close', roulette.close);
      io.on('connection', socket => {
        const token = sessionToken(socket.request);
        if (token && players.has(token)) void socket.join(playerRoom(token));
        socket.on('blackjack:subscribe', (id: unknown) => {
          if (id !== blackjackTable.id) return;
          void socket.join(blackjackRoom);
          socket.emit('table_state', { type: 'table_state', tableId: id,
            ...blackjackView(blackjack, token ? players.get(token)?.available ?? 0 : 0, token, Date.now()) });
        });
        socket.on('blackjack:unsubscribe', () => { void socket.leave(blackjackRoom); });
      });

      const notify = (table: Table, wallets: string[], round?: Round) => {
        io.emit('table:updated', { tableId: table.id });
        wallets.forEach(token => io.to(playerRoom(token)).emit('wallet:updated'));
        if (round) {
          round.entries.forEach(({ card, nickname }, seat) => {
            if (card) io.emit('card_dealt', {
              tableId: table.id, roundId: round.id, seat, nickname, card, faceUp: true,
            });
          });
          io.emit('round:settled', { tableId: table.id, roundId: round.id });
          io.emit('leaderboard:updated');
        }
      };

      const publishBlackjack = (event: ReturnType<typeof stepBlackjack>['event']) => {
        for (const socketId of io.sockets.adapter.rooms.get(blackjackRoom) ?? []) {
          const socket = io.sockets.sockets.get(socketId);
          if (!socket) continue;
          const token = sessionToken(socket.request);
          socket.emit(event.type, { ...event, tableId: blackjackTable.id,
            ...blackjackView(blackjack, token ? players.get(token)?.available ?? 0 : 0, token, Date.now()) });
        }
      };

      const timer = setInterval(() => {
        const now = Date.now();
        if (blackjack?.dueAt == null || blackjack.dueAt > now) return;
        const { state, event } = stepBlackjack(blackjack, { type: 'tick' }, now, 0);
        blackjack = state;
        publishBlackjack(event);
        if (blackjack.phase !== 'SETTLEMENT') {
          notify(blackjackTable, []);
          return;
        }
        const view = blackjackView(blackjack, 0);
        const entries = blackjack.players.map(({ nickname, playerId }, index) => {
          const wallet = players.get(playerId)!;
          const hands = view.players[index].hands;
          const stake = hands.reduce((sum, hand) => sum + hand.stake, 0);
          const payout = hands.reduce((sum, hand) => sum + hand.result!.payout, 0);
          wallet.available += payout;
          wallet.held -= stake;
          return { nickname, payout };
        });
        latestRound = { id: view.id, tableName: blackjackTable.name, game: 'blackjack', entries,
          winners: view.players.filter(player => player.hands.reduce((sum, hand) => sum + hand.result!.net, 0) > 0)
            .map(player => player.nickname),
          refunded: view.players.every(player => player.hands.every(hand => hand.result!.net === 0)) };
        blackjackTable.latestRound = latestRound;
        blackjackTable.seats.forEach(seat => { seat.ready = false; });
        notify(blackjackTable, blackjack.players.map(player => player.playerId), latestRound);
      }, 25);
      timer.unref();
      server.httpServer.on('close', () => clearInterval(timer));

      server.middlewares.use(async (request, response, next) => {
        const path = request.url?.split('?')[0];
        if (!path?.startsWith('/api/')) return next();

        const json = (status: number, value: unknown) => {
          response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          response.end(JSON.stringify(value));
        };
        const fail = (status: number, code: string, message: string) => json(status, { code, message });


        const token = sessionToken(request);
        const player = token ? players.get(token) : undefined;
        const match = /^\/api\/tables\/([^/]+)(?:\/(join|leave|ready|blackjack))?$/.exec(path);
        const table = match ? tables.find(item => item.id === match[1]) : undefined;
        const action = match?.[2];

        if (request.method === 'GET') {
          if (path === '/api/roulette') return json(200, roulette.state(request));
          if (path === '/api/me') return player ? json(200, player) : fail(401, 'SESSION_EXPIRED', 'Sign in to play.');
          if (path === '/api/tables') return json(200, tables);
          if (table?.game === 'blackjack' && action === 'blackjack') {
            return json(200, blackjackView(blackjack, player?.available ?? 0, token, Date.now()));
          }
          if (table && !action) return json(200, table);
          if (path === '/api/display') {
            const leaderboard = [...players.values()]
              .map(wallet => ({ nickname: wallet.nickname, chips: wallet.available + wallet.held }))
              .sort((a, b) => b.chips - a.chips || a.nickname.localeCompare(b.nickname))
              .slice(0, 10);
            return json(200, { tables, leaderboard, latestRound });
          }
        }

        if (request.method !== 'POST') return fail(404, 'NOT_FOUND', 'This page could not be found.');
        let body: Record<string, unknown>;
        try {
          body = await readBody(request);
        } catch {
          return fail(400, 'INVALID_BODY', 'Send a valid request.');
        }

        if (path === '/api/roulette/bets') {
          const { status, ...payload } = roulette.place(request, body);
          return json(status, payload);
        }

        if (path === '/api/signup') {
          if (player) return json(200, player);
          const nickname = typeof body.nickname === 'string' ? body.nickname.trim() : '';
          if (nickname.length < 2 || nickname.length > 18) return fail(400, 'INVALID_NICKNAME', 'Use 2–18 characters.');
          if ([...players.values()].some(wallet => wallet.nickname.toLowerCase() === nickname.toLowerCase())) {
            return fail(409, 'NICKNAME_TAKEN', 'That nickname is taken.');
          }
          const id = randomUUID();
          const wallet = { nickname, available: 500, held: 0, activeTableId: null };
          players.set(id, wallet);
          readyKeys.set(id, new Set());
          response.setHeader('Set-Cookie', `fest_fixture=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`);
          io.emit('leaderboard:updated');
          return json(201, wallet);
        }

        if (!player || !token) return fail(401, 'SESSION_EXPIRED', 'Sign in to play.');
        if (!table || !action) return fail(404, 'NOT_FOUND', 'Table could not be found.');
        const seat = table.seats.find(item => item.nickname === player.nickname);
        const current = table.game === 'blackjack' ? blackjack : null;
        if (action === 'blackjack') {
          if (table.game !== 'blackjack') return fail(404, 'NOT_FOUND', 'Blackjack table not found.');
          if (!current || body.roundId !== String(current.roundId) || body.version !== current.seq) {
            return fail(409, 'STALE_TURN', 'The table advanced. Check the current turn.');
          }
          const move = body.action as Action;
          const now = Date.now();
          if (!actions.includes(move) || current.players[current.hands[current.activeHand]?.seat]?.playerId !== token
            || now >= (current.dueAt ?? 0) || !legalActions(current, player.available, current.activeHand).includes(move)) {
            return fail(409, 'ILLEGAL_ACTION', 'That move is unavailable.');
          }
          const { state, event, debit: extra } = stepBlackjack(current, { type: move }, now, player.available);
          blackjack = state;
          player.available -= extra;
          player.held += extra;
          publishBlackjack(event);
          notify(table, [token]);
          return json(200, {});
        }
        if (action === 'ready' && typeof request.headers['idempotency-key'] === 'string'
          && readyKeys.get(token)?.has(request.headers['idempotency-key'])) return json(200, {});
        if (current && current.phase !== 'BETTING' && !(action === 'join' && seat)) {
          return fail(409, 'ROUND_IN_PROGRESS', 'Wait for this hand to finish.');
        }

        if (action === 'join') {
          if (seat) return json(200, {});
          if (player.activeTableId) return fail(409, 'ALREADY_SEATED', 'You already have a seat.');
          if (table.seats.length === table.capacity) return fail(409, 'TABLE_FULL', 'Table is full.');
          let position = 1;
          while (table.seats.some(item => item.position === position)) position++;
          table.seats.push({ nickname: player.nickname, ready: false, position });
          table.seats.sort((a, b) => a.position! - b.position!);
          player.activeTableId = table.id;
          notify(table, [token]);
          return json(200, {});
        }

        if (action === 'ready') {
          const key = request.headers['idempotency-key'];
          const keys = readyKeys.get(token)!;
          if (typeof key !== 'string' || typeof body.ready !== 'boolean') {
            return fail(400, 'INVALID_READY', 'A ready state and idempotency key are required.');
          }
          if (keys.has(key)) return json(200, {});
          if (!seat) return fail(409, 'NOT_SEATED', 'Join this table first.');
          if (seat.ready !== body.ready) {
            if (body.ready && player.available < table.stake) {
              return fail(409, 'INSUFFICIENT_CHIPS', 'You need more chips.');
            }
            seat.ready = body.ready;
            const amount = seat.ready ? table.stake : -table.stake;
            player.available -= amount;
            player.held += amount;
          }
          keys.add(key);
        } else if (seat) {
          if (seat.ready) {
            player.held -= table.stake;
            player.available += table.stake;
          }
          table.seats = table.seats.filter(item => item !== seat);
          player.activeTableId = null;
        }

        if (table.seats.length >= (table.game === 'blackjack' ? 1 : 2) && table.seats.every(item => item.ready)) {
          if (table.game === 'blackjack') {
            const roster = table.seats.map(({ nickname, position }) => ({
              nickname, position: position!, playerId: [...players].find(([, wallet]) => wallet.nickname === nickname)![0],
            }));
            const { state, event } = stepBlackjack(blackjack, {
              type: 'bet', players: roster, wager: table.stake,
              freshShoe: needsShoe(blackjack, roster.length) ? shuffledShoe(randomInt) : undefined,
            }, Date.now(), table.stake);
            blackjack = state;
            publishBlackjack(event);
            notify(table, [token]);
            return json(200, {});
          }
          const round = settle(table);
          latestRound = round;
          table.latestRound = round;
          const changed = [token];
          for (const [id, wallet] of players) {
            const entry = round.entries.find(item => item.nickname === wallet.nickname);
            if (!entry) continue;
            wallet.available += entry.payout;
            wallet.held -= table.stake;
            changed.push(id);
          }
          table.seats.forEach(item => { item.ready = false; });
          notify(table, [...new Set(changed)], round);
        } else {
          notify(table, [token]);
        }
        return json(200, {});
      });
    },
  };
}

function settle(table: Table): Round {
  const remaining = [...deck];
  const entries: Round['entries'] = table.seats.map(({ nickname }) => table.game === 'high-card'
    ? { nickname, card: remaining.splice(randomInt(remaining.length), 1)[0], payout: 0 }
    : { nickname, dice: [randomInt(1, 7), randomInt(1, 7)], payout: 0 });
  const scores = entries.map(entry => entry.card
    ? ranks.indexOf(entry.card.rank)
    : entry.dice!.reduce((sum, face) => sum + face, 0));
  const winners = entries.filter((_, i) => scores[i] === Math.max(...scores));
  const refunded = table.game === 'dice-duel' && winners.length > 1;
  const pot = entries.length * table.stake;
  if (refunded) {
    entries.forEach(entry => { entry.payout = table.stake; });
  } else {
    winners.forEach((entry, i) => {
      entry.payout = Math.floor(pot / winners.length) + Number(i < pot % winners.length);
    });
  }
  return { id: randomUUID(), tableName: table.name, game: table.game, entries, refunded,
    winners: refunded ? [] : winners.map(entry => entry.nickname) };
}
