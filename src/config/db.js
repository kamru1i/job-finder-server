import { MongoClient, ServerApiVersion } from "mongodb";

export const DB_NAME = "jobFinder";

let mongoClient = null;
let connectPromise = null;
let indexesPromise = null;

function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function getMongoClient() {
  if (mongoClient) {
    return mongoClient;
  }

  const { DB_USER, DB_PASS, MONGODB_URI } = process.env;

  let uri = MONGODB_URI;
  if (!uri) {
    if (!DB_USER || !DB_PASS) {
      throw createHttpError(
        500,
        "Database credentials (DB_USER / DB_PASS) are not configured."
      );
    }
    uri = `mongodb+srv://${encodeURIComponent(DB_USER)}:${encodeURIComponent(
      DB_PASS
    )}@cluster0.towmtg1.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;
  }

  mongoClient = new MongoClient(uri, {
    serverApi: {
      version: ServerApiVersion.v1,
      strict: true,
      deprecationErrors: true,
    },
  });

  return mongoClient;
}

export async function getDb() {
  const client = getMongoClient();
  if (!connectPromise) {
    connectPromise = client.connect().catch((err) => {
      connectPromise = null;
      throw err;
    });
  }
  await connectPromise;
  const db = client.db(DB_NAME);

  if (!indexesPromise) {
    indexesPromise = ensureIndexes(db).catch((err) => {
      indexesPromise = null;
      console.error("Failed to ensure MongoDB indexes:", err.message);
    });
  }

  return db;
}

export async function ensureIndexes(db) {
  const targetDb = db || (await getDb());
  await Promise.all([
    targetDb.collection("users").createIndex({ email: 1 }, { unique: true }),
    targetDb.collection("jobs").createIndex({ jobCategory: 1 }),
    targetDb.collection("jobs").createIndex({ status: 1 }),
    targetDb.collection("jobs").createIndex({ deadline: 1 }),
    targetDb.collection("jobs").createIndex({ companyName: 1 }),
    targetDb.collection("applications").createIndex({ jobId: 1 }),
    targetDb.collection("applications").createIndex({ email: 1 }),
    targetDb.collection("applications").createIndex({ userId: 1 }),
    targetDb.collection("applications").createIndex({ status: 1 }),
    targetDb
      .collection("savedJobs")
      .createIndex({ userId: 1, jobId: 1 }, { unique: true }),
    targetDb.collection("jobAlerts").createIndex({ email: 1 }),
    targetDb.collection("candidateEmail").createIndex({ email: 1 }),
  ]);
}

export async function closeDb() {
  if (mongoClient) {
    try {
      await mongoClient.close();
    } catch (err) {
      console.error("Error closing MongoDB client:", err.message);
    } finally {
      mongoClient = null;
      connectPromise = null;
      indexesPromise = null;
    }
  }
}
