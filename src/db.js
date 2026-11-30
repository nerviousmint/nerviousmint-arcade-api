import { MongoClient } from 'mongodb';

//singleton: one client and database for the process
let client;
let database;

//call once at startup (index.js); creates indexes on first connect
export async function connectToDatabase() {
    if (database) {
        return database;
    }

    const uri = process.env.MONGODB_URI;
    const databaseName = process.env.MONGODB_DB;

    if (!uri || !databaseName) {
        throw new Error('MONGODB_URI and MONGODB_DB must be set');
    }

    client = new MongoClient(uri);
    await client.connect();
    database = client.db(databaseName);
    //verify connection
    await database.command({ ping: 1 });
    //signup: duplicate email -> error 11000
    await database.collection('users').createIndex({ email: 1 }, { unique: true });
    //sessions auto-delete after 7 days (604800 seconds)
    await database.collection('sessions').createIndex({ createdAt: 1 }, { expireAfterSeconds: 604800 });
    return database;
}

//routes use this after connectToDatabase() has run
export function getDatabase() {
    if (!database) {
        throw new Error('Database is not connected');
    }

    return database;
}

//close connection when server shuts down
export async function closeDatabase() {
    if (client) {
        await client.close();
        client = undefined;
        database = undefined;
    }
}