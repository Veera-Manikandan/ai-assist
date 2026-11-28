const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const key = () => process.env.GEMINI_API_KEY;

export async function generate(prompt, fallback) {
  if (!key()) return fallback();
  try {
    const res = await fetch(`${API}/gemini-2.5-flash:generateContent?key=${key()}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.25, responseMimeType: 'application/json' } })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Gemini request failed');
    const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    const cleaned = text.replace(/^```(?:json)?\s*/i,'').replace(/```$/,'').trim();
    return JSON.parse(cleaned);
  } catch (e) { console.error('Gemini fallback:', e.message); return fallback(); }
}

export async function embed(text) {
  if (!key()) return null;
  try {
    const res = await fetch(`${API}/gemini-embedding-001:embedContent?key=${key()}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'models/gemini-embedding-001', content: { parts: [{ text: text.slice(0, 8000) }] } })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Embedding failed');
    return data.embedding?.values || null;
  } catch (e) { console.error('Embedding fallback:', e.message); return null; }
}

export function cosine(a,b) {
  if (!a?.length || !b?.length || a.length !== b.length) return 0;
  let dot=0, aa=0, bb=0;
  for(let i=0;i<a.length;i++){ dot+=a[i]*b[i]; aa+=a[i]*a[i]; bb+=b[i]*b[i]; }
  return dot/(Math.sqrt(aa)*Math.sqrt(bb)||1);
}
