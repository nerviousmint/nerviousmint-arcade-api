import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { authRoutes } from './auth.js';
import { connectToDatabase } from './db.js';
import { gameRoutes } from './games.js';

const app = new Hono();

app.route('/api/auth', authRoutes);
app.route('/api/games', gameRoutes);

app.onError((error, context) => {
    console.error(error);
    return context.json({ error: 'Internal server error' }, 500);
});

const port = Number(process.env.PORT || 3000);

try {
    await connectToDatabase();
    serve({ fetch: app.fetch, port, hostname: '0.0.0.0' });
    console.log(`Arcade API listening on port ${port}`);
} catch (error) {
    console.error('Failed to start Arcade API:', error.message);
    process.exitCode = 1;
}
