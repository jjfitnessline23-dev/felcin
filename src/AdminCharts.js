import React from 'react';
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, LabelList, PieChart, Pie, Cell, Legend,
} from 'recharts';

// Power BI-style admin charts for Felcin: new users + new posts per month,
// computed from the users/posts already loaded by the admin panel.
function ms(t) {
  if (!t) return 0;
  if (typeof t === 'number') return t;
  if (typeof t === 'string') return Date.parse(t) || 0;
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (typeof t.toDate === 'function') return t.toDate().getTime();
  if (typeof t.seconds === 'number') return t.seconds * 1000;
  return 0;
}

const AXIS = { fill: '#94a3b8', fontSize: 11 };
const GRID = '#94a3b8';

function Tip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div style={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 10, padding: '8px 12px' }}>
      <div style={{ color: '#94a3b8', fontSize: 11 }}>{label}</div>
      <div style={{ color: '#fff', fontWeight: 700 }}>{payload[0].value.toLocaleString()}</div>
    </div>
  );
}

export default function AdminCharts({ users = [], posts = [] }) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
    return { key: d.getFullYear() * 12 + d.getMonth(), label: d.toLocaleDateString('en-US', { month: 'short' }), users: 0, posts: 0 };
  });
  const bucket = (t) => {
    const d = new Date(ms(t));
    return months.find((m) => m.key === d.getFullYear() * 12 + d.getMonth());
  };
  users.forEach((u) => { const b = bucket(u.createdAt || u.joinedAt || u.created); if (b) b.users += 1; });
  posts.forEach((p) => { const b = bucket(p.createdAt); if (b) b.posts += 1; });

  const admins = users.filter((u) => u.role === 'admin').length;
  const suspended = users.filter((u) => u.suspended).length;
  const regular = Math.max(0, users.length - admins - suspended);
  const slices = [
    { name: 'Members', value: regular, color: '#16a34a' },
    { name: 'Admins', value: admins, color: '#6366f1' },
    { name: 'Suspended', value: suspended, color: '#dc2626' },
  ].filter((s) => s.value > 0);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginBottom: 20 }}>
      <div className="admin-block">
        <h3 className="admin-block-title">🆕 New users — last 6 months</h3>
        <ResponsiveContainer width="100%" height={220}>
          <AreaChart data={months} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="fxusers" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#16a34a" stopOpacity={0.5} />
                <stop offset="100%" stopColor="#16a34a" stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={GRID} strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS} axisLine={false} tickLine={false} width={28} allowDecimals={false} />
            <Tooltip content={<Tip />} />
            <Area type="monotone" dataKey="users" stroke="#16a34a" strokeWidth={2.5} fill="url(#fxusers)"
              dot={{ r: 3, fill: '#16a34a' }} activeDot={{ r: 5 }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="admin-block">
        <h3 className="admin-block-title">📝 New posts — last 6 months</h3>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={months} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="fxposts" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6366f1" stopOpacity={0.95} />
                <stop offset="100%" stopColor="#6366f1" stopOpacity={0.4} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={GRID} strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS} axisLine={false} tickLine={false} width={28} allowDecimals={false} />
            <Tooltip content={<Tip />} />
            <Bar dataKey="posts" fill="url(#fxposts)" radius={[5, 5, 0, 0]} maxBarSize={46}>
              <LabelList dataKey="posts" position="top" fill="#64748b" fontSize={11} formatter={(v) => (v ? v : '')} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {slices.length > 0 && (
        <div className="admin-block">
          <h3 className="admin-block-title">🍩 Users breakdown</h3>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie data={slices} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius="58%" outerRadius="82%" paddingAngle={2} stroke="#fff" strokeWidth={2}>
                {slices.map((s, i) => <Cell key={i} fill={s.color} />)}
              </Pie>
              <Tooltip />
              <Legend verticalAlign="bottom" height={28} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
