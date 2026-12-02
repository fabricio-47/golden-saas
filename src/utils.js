'use strict';

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseCookies(req) {
  const header = req.headers.cookie;
  const cookies = {};
  if (!header) return cookies;
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  });
  return cookies;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    const MAX = 2 * 1024 * 1024; // 2MB limit
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX) {
        reject(new Error('Corpo da requisição muito grande'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function parseFormBody(raw) {
  const params = new URLSearchParams(raw);
  const obj = {};
  for (const [key, value] of params.entries()) {
    if (obj[key] !== undefined) {
      if (Array.isArray(obj[key])) obj[key].push(value);
      else obj[key] = [obj[key], value];
    } else {
      obj[key] = value;
    }
  }
  return obj;
}

// O banco grava data/hora em UTC: datetime('now') do SQLite gera
// "AAAA-MM-DD HH:MM:SS" SEM fuso. Sem tratar, isso era lido como hora local e
// aparecia 3h adiantado. Aqui o formato do SQLite é lido como UTC e tudo é
// mostrado no horário de Brasília.
const TZ_BR = 'America/Sao_Paulo';
const SQLITE_DATETIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
function parseDbDate(value) {
  const s = String(value).trim();
  return new Date(SQLITE_DATETIME.test(s) ? s.replace(' ', 'T') + 'Z' : s);
}

function formatDate(isoString) {
  if (!isoString) return '-';
  const d = parseDbDate(isoString);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ_BR }) +
    ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TZ_BR });
}

function formatMoney(value) {
  const n = Number(value);
  if (isNaN(n)) return 'R$ 0,00';
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDateOnly(isoString) {
  if (!isoString) return '-';
  // Só data ("AAAA-MM-DD"): é uma data de calendário, mostra como está.
  if (isoString.length <= 10) {
    const d0 = new Date(isoString + 'T00:00:00');
    if (isNaN(d0.getTime())) return '-';
    return d0.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  const d = parseDbDate(isoString);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ_BR });
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!n || isNaN(n) || n <= 0) return '0 KB';
  const units = ['bytes', 'KB', 'MB', 'GB'];
  let value = n;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

module.exports = { escapeHtml, parseCookies, readBody, parseFormBody, formatDate, formatDateOnly, formatMoney, formatBytes };
