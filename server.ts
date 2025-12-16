import express from 'express';
import { Request, Response } from 'express'; // Type-only import
import { Pool } from 'pg'; // NEW: Postgres Connection
import cors from 'cors';
import bodyParser from 'body-parser';
import dotenv from 'dotenv';
import { GoogleGenerativeAI } from '@google/generative-ai';
import path from 'path'; // NEW: To serve the HTML file

dotenv.config();

const app = express();
app.use(cors());
app.use(bodyParser.json());

// 1. POSTGRES DATABASE SETUP (Replaces SQLite)
const pool = new Pool({
    connectionString: process.env.DATABASE_URL, // We will get this URL from Neon
    ssl: { rejectUnauthorized: false } // Required for secure cloud connections
});

// Create Table on Startup
const initDb = async () => {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS feedback (
                id SERIAL PRIMARY KEY, -- 'SERIAL' is Postgres for 'AUTOINCREMENT'
                message TEXT,
                sentiment TEXT,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log("✅ Database connected & synced");
    } catch (err) {
        console.error("❌ Database connection error:", err);
    }
};
initDb();

// 2. GEMINI AI SETUP
const apiKey = process.env.GEMINI_API_KEY;
const genAI = new GoogleGenerativeAI(apiKey || "");
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" }); // Use 1.5-flash for stability

const analyzeSentimentWithGemini = async (text: string): Promise<string> => {
    if (!apiKey) return "NEUTRAL";
    try {
        const prompt = `Analyze sentiment of: "${text}". Return ONLY ONE WORD: POSITIVE, NEGATIVE, MIXED, or NEUTRAL.`;
        const result = await model.generateContent(prompt);
        const response = await result.response;
        return response.text().trim().toUpperCase();
    } catch (error) {
        return 'NEUTRAL';
    }
};

// 3. API ROUTES
app.get('/api/feedback', async (req: Request, res: Response) => {
    try {
        const result = await pool.query("SELECT * FROM feedback ORDER BY id DESC");
        res.json({ data: result.rows }); // Postgres returns data in .rows
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/feedback', async (req: Request, res: Response) => {
    const { message } = req.body;
    if (!message) { res.status(400).json({ error: "Message is required" }); return; }

    const sentiment = await analyzeSentimentWithGemini(message);

    try {
        const result = await pool.query(
            "INSERT INTO feedback (message, sentiment) VALUES ($1, $2) RETURNING id",
            [message, sentiment]
        );
        res.json({ success: true, id: result.rows[0].id, analysis: sentiment });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

// 4. SERVE FRONTEND (NEW)
// Serve index.html when user visits the root URL
app.get('/', (req: Request, res: Response) => {
    res.sendFile(path.join(__dirname, '../index.html'));
});

const PORT = process.env.PORT || 3000; // Render sets the PORT automatically
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});