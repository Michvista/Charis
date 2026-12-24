import { NextResponse } from 'next/server';

const FALLBACK_SUGGESTIONS = [
  { title: 'Cashmere & Silk', temp: '68°F', detail: 'Light layering for crisp morning air' },
  { title: 'Structured Linen & Loafers', temp: '75°F', detail: 'Breathable tailoring for warm sunshine' },
  { title: 'Merino Wool & Leather', temp: '58°F', detail: 'Refined insulation against cool breeze' },
  { title: 'Double-Breasted Blazer & Suede', temp: '64°F', detail: 'Sophisticated transition attire' },
  { title: 'Poplin Shirt & Camel Coat', temp: '62°F', detail: 'Timeless luxury for afternoon meetings' },
  { title: 'Silk Trench & Tailored Trousers', temp: '70°F', detail: 'Effortless elegance for dinner' },
];

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const {
      timezone = 'UTC',
      currentTime = new Date().toISOString(),
      temp,
      condition,
      season,
      location,
    } = body;
    const apiKey = process.env.GROQ_API_KEY;
    let aiStatus = apiKey ? 'failed' : 'no-key';

    if (apiKey) {
      try {
        const contextParts = [`timezone ${timezone}`, `local time ${currentTime}`];
        if (temp) contextParts.push(`current temperature ${temp}°F`);
        if (condition) contextParts.push(`weather conditions: ${condition}`);
        if (season) contextParts.push(`season: ${season}`);
        if (location) contextParts.push(`location: ${location}`);
        const userContext = contextParts.join(', ');

        const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: 'openai/gpt-oss-120b',
            reasoning_effort: 'low',
            messages: [
              {
                role: 'system',
                content: 'You are Charis AI, an elite fashion director. Respond strictly with a JSON object: {"title": string, "temp": string, "detail": string}. Title should be 2-4 words (fabric/outfit pairing, e.g. Cashmere & Silk). Temp should be realistic e.g. 68°F. Detail should be a concise fashion recommendation under 10 words.',
              },
              {
                role: 'user',
                content: `Generate today's outfit recommendation for a user in ${userContext}. Ground the recommendation in the reported weather, season and location.`,
              },
            ],
            temperature: 0.9,
            response_format: { type: 'json_object' },
          }),
        });

        aiStatus = `http-${groqRes.status}`;
        if (groqRes.ok) {
          const data = await groqRes.json();
          const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{}');
          if (parsed.title && parsed.temp) {
            return NextResponse.json({
              title: parsed.title,
              temp: parsed.temp,
              detail: parsed.detail || 'Curated recommendation',
              source: 'groq-ai',
            });
          }
        }
      } catch (groqErr) {
        console.warn('Groq API call error:', groqErr);
      }
    }

    // Temperature-aware fallback so the suggestion always fits the climate,
    // even when Groq is unavailable (no more random cold-weather picks for hot places).
    const tempNum = Number(temp);
    let fallback;
    if (!Number.isNaN(tempNum)) {
      const t = Math.round(tempNum);
      if (t >= 80) {
        fallback = { title: 'Linen Shirt & Wide Trousers', temp: `${t}°F`, detail: 'Breathable lightweight layers for warm sun' };
      } else if (t >= 65) {
        fallback = { title: 'Silk Trench & Tailored Trousers', temp: `${t}°F`, detail: 'Effortless elegance for mild weather' };
      } else if (t >= 55) {
        fallback = { title: 'Cashmere Knit & Wool Coat', temp: `${t}°F`, detail: 'Insulating warmth for crisp, chilly air' };
      } else {
        fallback = { title: 'Merino Wool & Leather', temp: `${t}°F`, detail: 'Refined insulation against cool breeze' };
      }
    } else {
      fallback = FALLBACK_SUGGESTIONS[Math.floor(Math.random() * FALLBACK_SUGGESTIONS.length)];
    }

    return NextResponse.json({
      ...fallback,
      source: 'curated-temperature',
      aiStatus,
    });
  } catch (err) {
    const randomItem = FALLBACK_SUGGESTIONS[Math.floor(Math.random() * FALLBACK_SUGGESTIONS.length)];
    return NextResponse.json({
      ...randomItem,
      source: 'fallback',
    });
  }
}
