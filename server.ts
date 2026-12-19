import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const KEYFRAME_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    clipName: { type: 'string' },
    duration: { type: 'number' },
    expression: {
      type: 'string',
      enum: ['neutral', 'happy', 'angry', 'sad', 'surprised', 'focused'],
    },
    tempoMultiplier: { type: 'number' },
    summary: { type: 'string' },
    keyframes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          timeNorm: { type: 'number' },
          easing: { type: 'string', enum: ['linear', 'easeInOut', 'bounce'] },
          rootXNorm: { type: 'number' },
          rootYNorm: { type: 'number' },
          hip: { type: 'number' },
          torso: { type: 'number' },
          head: { type: 'number' },
          arm_l_upper: { type: 'number' },
          arm_l_lower: { type: 'number' },
          arm_r_upper: { type: 'number' },
          arm_r_lower: { type: 'number' },
          leg_l_upper: { type: 'number' },
          leg_l_lower: { type: 'number' },
          leg_r_upper: { type: 'number' },
          leg_r_lower: { type: 'number' },
        },
        required: [
          'timeNorm',
          'easing',
          'rootXNorm',
          'rootYNorm',
          'hip',
          'torso',
          'head',
          'arm_l_upper',
          'arm_l_lower',
          'arm_r_upper',
          'arm_r_lower',
          'leg_l_upper',
          'leg_l_lower',
          'leg_r_upper',
          'leg_r_lower',
        ],
      },
    },
  },
  required: ['clipName', 'duration', 'expression', 'tempoMultiplier', 'summary', 'keyframes'],
};

const SYSTEM_INSTRUCTION = `Kamu adalah animator 2D rigging chibi profesional. Tugasmu mengubah prompt gerakan bahasa Indonesia menjadi 8 sampai 10 keyframe animasi mulus yang meloop sempurna (keyframe pertama timeNorm=0 dan terakhir timeNorm=1 harus pose identik).

Sistem koordinat layar 2D (X ke kanan, Y ke bawah, sudut dalam RADIAN relatif terhadap T-Pose):
- rootXNorm: pergeseran horizontal root relatif terhadap tinggi karakter (batas aman -0.15..0.15; negatif = ke kiri, positif = ke kanan).
- rootYNorm: pergeseran vertikal root relatif terhadap tinggi karakter (batas aman -0.18..0.10; negatif = melompat ke atas, positif = jongkok/turun).
- hip (-0.2..0.2), torso (-0.3..0.3), head (-0.42..0.42): positif = miring/angguk ke kanan, negatif = miring ke kiri.
- Lengan Kiri (di sisi kiri layar, rest pose mengarah ke kiri):
  * arm_l_upper: NEGATIF (-0.85..-0.45) = turun santai; POSITIF (+0.35..+0.95) = angkat ke atas.
  * arm_l_lower: NEGATIF (-0.9..-0.1) = tekuk turun/keluar; POSITIF (+0.2..+1.1) = tekuk ke atas/melambai.
- Lengan Kanan (di sisi kanan layar, rest pose mengarah ke kanan):
  * arm_r_upper: POSITIF (+0.45..+0.85) = turun santai; NEGATIF (-0.95..-0.35) = angkat ke atas.
  * arm_r_lower: POSITIF (+0.1..+0.9) = tekuk turun; NEGATIF (-1.1..-0.2) = tekuk ke atas/melambai.
- Kaki (rest pose mengarah lurus ke bawah):
  * leg_l_upper, leg_r_upper (-0.52..0.52): positif = ayun kiri, negatif = ayun kanan.
  * leg_l_lower, leg_r_lower (-0.72..0.72): tekukan lutut.

Aturan wajib:
1. Hasilkan minimal 8 dan maksimal 10 keyframe dengan timeNorm menaik dari 0.0 hingga 1.0.
2. Sesuaikan tempo: "pelan/santai" -> duration ~2.4-3.0 dtk (tempoMultiplier 0.7); normal -> ~1.6-2.2 dtk (1.0); "cepat/heboh/semangat" -> ~1.1-1.5 dtk (1.35).
3. Gabungkan aksi jika prompt memuat lebih dari satu aksi (misal berjalan + melambai, gembira + lompat).
4. Pilih expression yang paling cocok: happy, angry, sad, surprised, focused, atau neutral.
5. Jangan pernah melewati batas sudut anatomi di atas agar mesh tidak robek.`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/ai-status', (_req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    const available = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
    res.json({ available });
  });

  app.post('/api/generate-animation', async (req, res) => {
    const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!rawPrompt || rawPrompt.length > 300) {
      res.status(400).json({ error: 'Prompt gerakan wajib diisi (maksimal 300 karakter).' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY belum tersedia di Settings > Secrets. Anda tetap dapat menggunakan mode Offline Smart Motion (Instan).',
      });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Buat animasi 2D chibi untuk perintah: "${rawPrompt}". Pastikan hasil JSON valid sesuai skema.`,
        system_instruction: SYSTEM_INSTRUCTION,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: KEYFRAME_RESPONSE_SCHEMA,
        },
        store: false,
      });

      const text = interaction.output_text?.trim();
      if (!text) {
        res.status(502).json({ error: 'Model Gemini tidak mengembalikan JSON keyframe.' });
        return;
      }

      const parsed = JSON.parse(text);
      res.json({ data: parsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menghubungi Gemini API.';
      res.status(502).json({
        error: `Gemini API gagal menghasilkan animasi: ${message}`,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KineRig Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
