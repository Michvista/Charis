import {
  Bar,
  BarChart,
  Cell,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type TooltipProps = { active?: boolean; payload?: Array<{ value: number }>; label?: string; unit: string };

function ChartTooltip({ active, payload, label, unit }: TooltipProps) {
  if (!active || !payload?.length) return null;
  const { value } = payload[0];
  return (
    <div className="bg-[#1e1b18] text-white rounded-lg px-3 py-2 text-xs capitalize">
      <b>{label}</b>: {value} {unit}{value === 1 ? '' : 's'}
    </div>
  );
}

export function CategoryChart({ data }: { data: Array<{ subject: string; value: number }> }) {
  return (
    <ResponsiveContainer width="100%" height={288}>
      <RadarChart data={data} outerRadius={90}>
        <PolarGrid stroke="#d9c1c0" />
        <PolarAngleAxis dataKey="subject" tick={{ fontSize: 11, fill: '#1e1b18', fontWeight: 600 }} />
        <Radar dataKey="value" stroke="#380208" fill="#380208" fillOpacity={0.25} strokeWidth={2} />
        <Tooltip content={<ChartTooltip unit="piece" />} cursor={false} />
      </RadarChart>
    </ResponsiveContainer>
  );
}

export function WearChart({ data }: { data: Array<{ week: string; count: number }> }) {
  const most = Math.max(...data.map((d) => d.count));
  return (
    <ResponsiveContainer width="100%" height={288}>
      <BarChart data={data} barSize={28}>
        <XAxis dataKey="week" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#544342' }} />
        <YAxis hide />
        <Tooltip content={<ChartTooltip unit="wear" />} cursor={false} />
        <Bar dataKey="count" radius={[4, 4, 0, 0]}>
          {data.map((d) => <Cell key={d.week} fill={d.count === most ? '#380208' : '#c9a9a7'} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
