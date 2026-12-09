import { Router } from 'express';
import type { Block, NewsletterSettings } from '@byggnytt/shared';
import { buildMjml } from '../services/mjml-builder.js';
import { renderWebHtml } from '../services/web-renderer.js';

const router = Router();

// POST /api/render - Webb-HTML för förhandsgranskning
router.post('/', (req, res, next) => {
  try {
    const { blocks, settings, channel } = req.body as {
      blocks: Block[];
      settings: NewsletterSettings;
      channel?: string;
    };

    if (!blocks || !settings) {
      res.status(400).json({ error: 'blocks och settings krävs' });
      return;
    }

    if (!Array.isArray(blocks)) {
      res.status(400).json({ error: 'blocks måste vara en lista' });
      return;
    }

    const html = renderWebHtml(blocks, settings, { standalone: true, channel });

    res.json({ html, type: 'preview' });
  } catch (err) {
    next(err);
  }
});

// POST /api/render/mjml - Mailkompatibel HTML via MJML
router.post('/mjml', async (req, res, next) => {
  try {
    const { blocks, settings, channel } = req.body as {
      blocks: Block[];
      settings: NewsletterSettings;
      channel?: string;
    };

    if (!blocks || !settings) {
      res.status(400).json({ error: 'blocks och settings krävs' });
      return;
    }

    if (!Array.isArray(blocks)) {
      res.status(400).json({ error: 'blocks måste vara en lista' });
      return;
    }

    const result = await buildMjml(blocks, settings, channel);

    if (result.errors.length > 0) {
      console.warn('MJML-varningar:', result.errors);
    }

    res.json({
      html: result.html,
      type: 'email',
      warnings: result.errors.length > 0 ? result.errors : undefined,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
