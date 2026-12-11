/**
 * Revenue rules for the payment-system exports (validated by LavCom, 11/12/2026).
 *
 * These tests use small synthetic files that reproduce the real export formats.
 * They guard the revenue (CA) used in every LavCom Performances report.
 */
import { describe, it, expect } from 'vitest';
import { parseMultiCsvFile } from './parseMultiCsv';
import { buildEventsDedupeKey } from './buildDedupeKey';

const sumCents = (rows: { status: string; amount_cents: number | null }[]) =>
  rows.filter(r => r.status === 'importable').reduce((s, r) => s + (r.amount_cents || 0), 0);

const sumByMode = (rows: { status: string; amount_cents: number | null; normalized_mode: string | null }[], mode: string) =>
  rows
    .filter(r => r.status === 'importable' && r.normalized_mode === mode)
    .reduce((s, r) => s + (r.amount_cents || 0), 0);

describe("Touch'n'Pay (Events export)", () => {
  const csv = [
    '﻿Events',
    '',
    'id,type,name,payment_mode,amount,price,change,detail,date',
    '"a1","reset","","",0,0,0,"crash","2026-11-01 05:01:00"',
    '"a2","vend","Lave linge 6","cb",450,450,0,"rejected","2026-11-01 07:15:12"', // card refused: not CA
    '"a3","vend","Lessive","esp",1000,60,940,"","2026-11-01 07:22:52"',          // cash: price 0,60 (not 10,00 inserted)
    '"a4","vend","Lave linge 5","cb",450,450,0,"","2026-11-01 08:00:00"',         // card: 4,50
    '"a5","vend","Seche linge 1","fi",150,150,0,"simplypay","2026-11-01 09:00:00"', // loyalty spending: not CA
    '"a6","vend","SIRENE","",0,0,0,"freesale","2026-11-01 10:00:00"',             // free sale: not CA
    '"a7","vend","rech CB","cb",1000,1000,0,"","2026-11-01 15:47:57"',            // card top-up: 10,00
    '"a8","topup","","CB",1000,0,0,"simplypay","2026-11-01 15:48:03"',            // same top-up, technical line: ignored
    '"a9","topup","","esp",500,0,0,"simplypay","2026-11-01 17:43:05"',            // cash top-up: 5,00
    '"a10","finCycleNotificaton","Lave linge 4","",0,0,0,"22164","2026-11-01 21:00:20"',
    '"a11","vend","Seche linge 2","cb",300,300,0,"","2026-11-01 23:59:30"',       // late evening: stays on 01/11
  ].join('\r\n');

  const rows = parseMultiCsvFile('11-NOV.csv', csv);

  it('detects the Events format', () => {
    expect(rows[0]?.detected_type).toBe('events');
  });

  it('counts only card and cash sales plus card and cash top-ups', () => {
    // 0,60 + 4,50 + 10,00 + 5,00 + 3,00 = 23,10 €
    expect(sumCents(rows)).toBe(2310);
    expect(rows).toHaveLength(5);
  });

  it('splits card and cash correctly', () => {
    expect(sumByMode(rows, 'CB')).toBe(450 + 1000 + 300);
    expect(sumByMode(rows, 'ESP')).toBe(60 + 500);
    expect(sumByMode(rows, 'FI')).toBe(0);
  });

  it('labels cash top-ups', () => {
    expect(rows.some(r => r.machine === 'Rechargement espèces' && r.amount_cents === 500)).toBe(true);
  });

  it('keeps two identical sales in the same minute as two sales', () => {
    const twin = parseMultiCsvFile('twin.csv', [
      'Events',
      '',
      'id,type,name,payment_mode,amount,price,change,detail,date',
      '"t1","vend","Seche linge 1","cb",150,150,0,"","2026-11-30 20:15:05"',
      '"t2","vend","Seche linge 1","cb",150,150,0,"","2026-11-30 20:15:40"',
    ].join('\n'));
    const keys = twin.map(r => buildEventsDedupeKey({ siteId: 'site', eventId: r.transaction_no! }));
    expect(new Set(keys).size).toBe(2);
  });

  it('keeps the local date of late-evening transactions', () => {
    const late = rows.find(r => r.machine === 'Seche linge 2');
    expect(late?.date_iso).toBe('2026-11-01');
    expect(late?.time).toBe('23:59');
  });
});

describe('Wi-Line (current export with "N° Transaction")', () => {
  const csv = [
    '﻿"N° Transaction";Date/Heure(Europe/Paris);Type;Details;Selection;Description;Pièce;Billet;"Carte bancaire";Fidélitée;Prix;Insérée;Rendue',
    '194979;"2026-10-25 21:19:20";Démarrage;*;22;"Séchoirs 13kg";2;0;0;0;2;2;0',
    '194978;"2026-10-25 21:18:24";Démarrage;*;22;"Séchoirs 13kg";0;5;0;0;2;5;3',
    '194970;"2026-10-25 19:39:04";Annulé;*;20;"Séchoirs 13kg";1;0;0;0;2;1;1',
    '194968;"2026-10-25 19:30:40";Démarrage;*;17;"Machines 12kg";0;0;8;0;8;8;0',
  ].join('\n');

  const rows = parseMultiCsvFile('Transactions detaillees.csv', csv);

  it('detects the Wi-Line format', () => {
    expect(rows[0]?.detected_type).toBe('wiline');
  });

  it('reads the combined date and time column', () => {
    expect(rows.every(r => r.status === 'importable')).toBe(true);
    expect(rows[0].date_iso).toBe('2026-10-25');
    expect(rows[0].time).toBe('21:19');
  });

  it('counts only "Démarrage" lines at their price', () => {
    // 2,00 + 2,00 + 8,00 = 12,00 € (the cancelled line is excluded)
    expect(sumCents(rows)).toBe(1200);
    expect(rows).toHaveLength(3);
  });

  it('uses the transaction number as unique identifier', () => {
    expect(rows[0].external_id).toBe('wiline:tx:194979');
    // Two starts on the same dryer within one minute stay distinct
    expect(new Set(rows.map(r => r.external_id)).size).toBe(rows.length);
  });
});
