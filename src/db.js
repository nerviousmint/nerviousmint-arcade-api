import { MongoClient } from 'mongodb';

let client;
let database;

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
    await database.command({ ping: 1 });
    await database.collection('users').createIndex({ email: 1 }, { unique: true });
    await database.collection('sessions').createIndex({ createdAt: 1 }, { expireAfterSeconds: 604800 });
    return database;
}

export function getDatabase() {
    if (!database) {
        throw new Error('Database is not connected');
    }

    return database;
}

export async function closeDatabase() {
    if (client) {
        await client.close();
        client = undefined;
        database = undefined;
    }
}
