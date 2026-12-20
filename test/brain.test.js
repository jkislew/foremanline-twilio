import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session, TicketStore, detectLang } from '../src/brain.js';

const fresh = () => { const s = new TicketStore(); return { s, sess: new Session(s, { from: '+6281200000000' }) }; };

test('safety report escalates to P1 with read-back before filing', () => {
  const { s, sess } = fresh();
  assert.match(sess.handle('there is a loose scaffold plank, someone could fall').text, /Safety first/);
  assert.match(sess.handle('third floor, east side, nobody hurt').text, /read that back.*P1/);
  assert.equal(s.list().length, 0, 'nothing filed before confirmation');
  const done = sess.handle('yes');
  assert.match(done.text, /FL-1042.*P1.*safety officer/);
  assert.equal(s.get('FL-1042').status, 'escalated');
});

test('Indonesian material delivery is answered in Indonesian', () => {
  const { sess } = fresh();
  assert.match(sess.handle('semen 40 sak sudah datang di gudang').text, /lantai atau area/);
  assert.match(sess.handle('gudang bawah').text, /Saya ulangi/);
  assert.match(sess.handle('ya').text, /Tersimpan\. Tiket Anda FL-1042/);
});

test('caller can reject the read-back and nothing is filed', () => {
  const { s, sess } = fresh();
  sess.handle('cement delivery arrived'); sess.handle('warehouse');
  assert.match(sess.handle('no').text, /discarded/);
  assert.equal(s.list().length, 0);
});

test('status lookup by ticket number', () => {
  const { sess } = fresh();
  sess.handle('progress: floor two pouring finished'); sess.handle('floor two'); sess.handle('yes');
  assert.match(sess.handle('check ticket FL-1042 status').text, /FL-1042: progress/);
  assert.match(sess.handle('status FL-9999').text, /tidak ketemu/); // "tiket/status" phrasing flips session to Indonesian
});

test('DTMF fallback: 2 opens a safety report on a noisy site', () => {
  const { sess } = fresh();
  assert.match(sess.handleDtmf('2').text, /Safety first/);
  assert.match(sess.handleDtmf('0').text, /material delivery/);
});

test('language detection', () => {
  assert.equal(detectLang('tolong catat bahan datang'), 'id');
  assert.equal(detectLang('cement has arrived'), 'en');
});
