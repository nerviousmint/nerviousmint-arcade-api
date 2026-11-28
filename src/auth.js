import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { Hono } from 'hono';
import { getDatabase } from './db.js';

export const authRoutes = new Hono();

function publicUser(user) {
    return { id: user._id, email: user.email };
}

async function readCredentials(context) {
    try {
        const body = await context.req.json();
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return { error: context.json({ error: 'Request body must be a JSON object' }, 400) };
        }

        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
            return { error: context.json({ error: 'A valid email and a password of at least 8 characters are required' }, 400) };
        }

        return { email, password };
    } catch {
        return { error: context.json({ error: 'Request body must be valid JSON' }, 400) };
    }
}

export async function getCurrentSession(context) {
    const authorization = context.req.header('Authorization') || '';
    const match = authorization.match(/^Bearer ([\w-]+)$/);

    if (!match) {
        return null;
    }

    const database = getDatabase();
    const session = await database.collection('sessions').findOne({ _id: match[1] });

    if (!session) {
        return null;
    }

    const user = await database.collection('users').findOne({ _id: session.userId });
    return user ? { sessionId: session._id, user } : null;
}

authRoutes.post('/signup', async (context) => {
    const credentials = await readCredentials(context);
    if (credentials.error) return credentials.error;

    const database = getDatabase();
    const user = {
        _id: randomUUID(),
        email: credentials.email,
        passwordHash: await bcrypt.hash(credentials.password, 10)
    };

    try {
        await database.collection('users').insertOne(user);
    } catch (error) {
        if (error.code === 11000) {
            return context.json({ error: 'Email is already registered' }, 409);
        }
        throw error;
    }

    return context.json({ user: publicUser(user) }, 201);
});

authRoutes.post('/login', async (context) => {
    const credentials = await readCredentials(context);
    if (credentials.error) return credentials.error;

    const database = getDatabase();
    const user = await database.collection('users').findOne({ email: credentials.email });

    if (!user || !(await bcrypt.compare(credentials.password, user.passwordHash))) {
        return context.json({ error: 'Email or password is incorrect' }, 401);
    }

    const sessionId = randomUUID();
    await database.collection('sessions').insertOne({
        _id: sessionId,
        userId: user._id,
        createdAt: new Date()
    });

    return context.json({ user: publicUser(user), sessionId }, 200);
});

authRoutes.post('/logout', async (context) => {
    const session = await getCurrentSession(context);
    if (!session) return context.json({ error: 'Authentication required' }, 401);

    await getDatabase().collection('sessions').deleteOne({ _id: session.sessionId });
    return context.json({ ok: true }, 200);
});

authRoutes.get('/me', async (context) => {
    const session = await getCurrentSession(context);
    if (!session) return context.json({ error: 'Authentication required' }, 401);

    return context.json({ user: publicUser(session.user) }, 200);
});
