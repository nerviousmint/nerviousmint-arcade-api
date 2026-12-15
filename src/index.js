import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { authRoutes } from './auth.js';
import { connectToDatabase } from './db.js';
import { gameRoutes } from './games.js';
import { oauthRoutes } from './oauth.js';

import { ticketRoutes } from './tickets.js';
import { roomRoutes } from './rooms.js';
import { attachWebSocket } from './socket.js';

//main app: wire routes and start HTTP server
const app = new Hono();

//mount auth and game APIs
app.route('/api/auth', authRoutes);
app.route('/api/games', gameRoutes);
app.route('/api/auth', oauthRoutes);   

app.route('/api/tickets', ticketRoutes);
app.route('/api/rooms', roomRoutes);

//uncaught errors in routes become 500 JSON
app.onError((error, context) => {
    console.error(error);
    return context.json({ error: 'Internal server error' }, 500);
});

const port = Number(process.env.PORT || 3000);

try {
    //connect Mongo before accepting requests
    await connectToDatabase();
    //start server; each request goes to app.fetch
    const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' });
    //WebSocket shares the same port, at path /ws
    attachWebSocket(server);

    console.log(`Arcade API listening on port ${port}`);
} catch (error) {
    console.error('Failed to start Arcade API:', error.message);
    process.exitCode = 1;
}