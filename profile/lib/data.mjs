import fs from 'node:fs/promises';
import path from 'node:path';

function generateSampleCalendar() {
  const weeks = [];
  const end = new Date('2026-12-15T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 52 * 7 + 1);

  let totalContributions = 0;
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let w = 0; w < 52; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      const cur = new Date(start);
      cur.setUTCDate(start.getUTCDate() + w * 7 + d);
      const date = cur.toISOString().slice(0, 10);
      const r = rand();
      let count = 0;
      if (w >= 20 && w <= 22) {
        count = Math.floor(r * 6) + 2; // 21-day sample streak
      } else if (w === 51 && d >= 3) {
        count = Math.floor(r * 5) + 1;
      } else if (r > 0.42) {
        count = Math.floor(r * 8) + 1;
      }
      totalContributions += count;
      contributionDays.push({ date, contributionCount: count });
    }
    weeks.push({ contributionDays });
  }
  return { totalContributions, weeks };
}

export function computeStreaks(calendar) {
  const days = [];
  for (const w of calendar.weeks || []) {
    for (const d of w.contributionDays || []) {
      days.push(d);
    }
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  let longest = { count: 0, start: '', end: '' };
  let cur = { count: 0, start: '', end: '' };

  for (const day of days) {
    if (day.contributionCount > 0) {
      if (cur.count === 0) cur.start = day.date;
      cur.count += 1;
      cur.end = day.date;
      if (cur.count > longest.count) {
        longest = { ...cur };
      }
    } else {
      cur = { count: 0, start: '', end: '' };
    }
  }

  // Current streak: count backwards from the end (allowing today to be 0 if yesterday > 0)
  let current = { count: 0, start: '', end: '' };
  if (days.length > 0) {
    let idx = days.length - 1;
    if (days[idx].contributionCount === 0 && idx > 0 && days[idx - 1].contributionCount > 0) {
      idx -= 1;
    }
    while (idx >= 0 && days[idx].contributionCount > 0) {
      if (current.count === 0) current.end = days[idx].date;
      current.start = days[idx].date;
      current.count += 1;
      idx -= 1;
    }
  }

  return {
    total: calendar.totalContributions || days.reduce((s, d) => s + d.contributionCount, 0),
    longest,
    current,
    days,
  };
}

export async function loadGithubData(profileDir) {
  const dataPath = path.join(profileDir, 'data', 'github.json');
  try {
    const raw = await fs.readFile(dataPath, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...parsed, isSample: false };
  } catch {
    return {
      isSample: true,
      followers: 28,
      commits: 412,
      pullRequests: 19,
      issues: 14,
      stars: 34,
      repos: 18,
      calendar: generateSampleCalendar(),
      languages: [
        { name: 'Python', size: 54000, color: '#3572A5' },
        { name: 'TypeScript', size: 21000, color: '#3178C6' },
        { name: 'Jupyter Notebook', size: 12000, color: '#DA5B0B' },
        { name: 'C++', size: 8000, color: '#F34B7D' },
        { name: 'SQL', size: 5000, color: '#E38C00' },
      ],
    };
  }
}
