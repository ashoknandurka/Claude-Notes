// file: src/mongo/connection.js
import mongoose from 'mongoose';

export async function connectMongo(url = process.env.MONGO_URL, { dbName } = {}) {
  mongoose.set('strictQuery', true);                   // unknown fields in filters are dropped, not passed to MongoDB
  mongoose.set('sanitizeFilter', true);                // { $ne: ... } inside user values is neutralized (chapter 6)
  const conn = await mongoose.createConnection(url, {
    dbName,
    maxPoolSize: 10,                                   // connections per process
    serverSelectionTimeoutMS: 5_000,                   // fail fast when the database is unreachable
    socketTimeoutMS: 30_000,
  }).asPromise();
  conn.on('disconnected', () => console.warn('mongo: disconnected'));
  conn.on('reconnected', () => console.warn('mongo: reconnected'));
  return conn;
}
