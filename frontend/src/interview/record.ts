import { useEffect, useState } from 'react';

const key = 'syntax-and-stakes.interview-record';
const event = 'syntax-interview-record';
type Record = { wins: number; losses: number };
let storageWritable = true;
let fallback: Record = { wins: 0, losses: 0 };

function normalizeCount(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function loadRecord(): Record {
  if (!storageWritable) return fallback;
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) return fallback;
    const data = JSON.parse(stored);
    return { wins: normalizeCount(data?.wins), losses: normalizeCount(data?.losses) };
  } catch {
    return fallback;
  }
}

export function recordVerdict(outcome: 'hired' | 'rejected') {
  const current = loadRecord();
  fallback = { wins: current.wins + Number(outcome === 'hired'), losses: current.losses + Number(outcome === 'rejected') };
  try {
    localStorage.setItem(key, JSON.stringify(fallback));
  } catch {
    storageWritable = false;
  }
  window.dispatchEvent(new Event(event));
}

export function useInterviewRecord() {
  const [record, setRecord] = useState(loadRecord);
  useEffect(() => {
    const update = () => setRecord(loadRecord());
    const storage = (change: StorageEvent) => {
      if (change.key === key || change.key === null) update();
    };
    window.addEventListener(event, update);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener(event, update);
      window.removeEventListener('storage', storage);
    };
  }, []);
  return record;
}
