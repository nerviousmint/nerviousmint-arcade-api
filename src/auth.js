import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { Hono } from 'hono';
import { getDatabase } from './db.js';

export const authRoutes = new Hono();

//POST /api/auth/signup
// check credential -- create user -- check DB -- insert user
authRoutes.post('/signup', async (context) => {
    const credentials = await readCredentials(context);
    if (credentials.error) return credentials.error;

    const database = getDatabase();
    const user = {
        //generate id
        _id: randomUUID(),
        //get email and password from credentials
        email: credentials.email,
        passwordHash: await bcrypt.hash(credentials.password, 10)
    };

    try {
        //create new 
        await database.collection('users').insertOne(user);
    } catch (error) {
        if (error.code === 11000) {
            return context.json({ error: 'Email is already registered' }, 409);
        }
        throw error;
    }

    return context.json({ user: publicUser(user) }, 201);
});

//POST /api/auth/login
// check credential -- check DB -- create session
authRoutes.post('/login', async (context) => {
    const credentials = await readCredentials(context);
    if (credentials.error) return credentials.error;

    const database = getDatabase();
    const user = await database.collection('users').findOne({ email: credentials.email });
    // if user not exist or unmatch password, error
    if (!user || !(await bcrypt.compare(credentials.password, user.passwordHash))) {
        return context.json({ error: 'Email or password is incorrect' }, 401);
    }
    // generate new sessionID
    const sessionId = await createSession(user, database);

    return context.json({ user: publicUser(user), sessionId }, 200);
}); 

// helper method to create a session
// ensure /login and /oauth get the same sessionId
export async function createSession(user, database ){
    const sessionId = randomUUID();
    await database.collection('sessions').insertOne({
    _id: sessionId,
    userId: user._id,
        //7 days, outdate will delete by db
    createdAt: new Date()
});
return sessionId;
}

//POST /api/auth/logout
authRoutes.post('/logout', async (context) => {
    // get sessionID from req
    const session = await getCurrentSession(context);
    // return if not a valid session
    if (!session) return context.json({ error: 'Authentication required' }, 401);
    // delete -- cannot find -- logout
    await getDatabase().collection('sessions').deleteOne({ _id: session.sessionId });
    return context.json({ ok: true }, 200);
});

//GET /api/auth/me
authRoutes.get('/me', async (context) => {
    const session = await getCurrentSession(context);
    if (!session) return context.json({ error: 'Authentication required' }, 401);

    return context.json({ user: publicUser(session.user) }, 200);
});

export function publicUser(user) {
    return { id: user._id, email: user.email };
}
//helper method: read & parse & validate password and email
async function readCredentials(context) {
    try {
        //async, wait result for read and parse req
        const body = await context.req.json();
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return { error: context.json({ error: 'Request body must be a JSON object' }, 400) };
        }
        //validate whether is string
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        //validate format
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
            return { error: context.json({ error: 'A valid email and a password of at least 8 characters are required' }, 400) };
        }

        return { email, password };
    } catch {
        return { error: context.json({ error: 'Request body must be valid JSON' }, 400) };
    }
}
//helper method: authorization -- sessionid --find user 
export async function getCurrentSession(context) {
    //get sessionID from req
    const authorization = context.req.header('Authorization') || '';
    const match = authorization.match(/^Bearer ([\w-]+)$/);

    if (!match) {
        return null;
    }
    //try match sessionID; if find, get user(as already login)
    const database = getDatabase();
    const session = await database.collection('sessions').findOne({ _id: match[1] });

    if (!session) {
        return null;
    }

    const user = await database.collection('users').findOne({ _id: session.userId });
    return user ? { sessionId: session._id, user } : null;
}
