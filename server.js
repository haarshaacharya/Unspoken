require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;

// Persistence directory & Permanent Media Uploads directory
const DATA_DIR = path.join(__dirname, "data");
const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
const DIARY_FILE = path.join(DATA_DIR, "diary.json");
const BACKUP_FILE = path.join(DATA_DIR, "diary.backup.json");
const TEMP_FILE = path.join(DATA_DIR, "diary.json.tmp");

[DATA_DIR, UPLOADS_DIR].forEach((dir) => {
    if (!fs.existsSync(dir)) {
        try {
            fs.mkdirSync(dir, { recursive: true });
        } catch (e) {
            console.warn("Could not create directory:", dir, e);
        }
    }
});

function isValidEditorKey(key) {
    if (!key) return false;
    const adminPassword = (process.env.ADMIN_PASSWORD || process.env.SECRET_PASSWORD || "Haarsh20").toLowerCase();
    const validEditors = [adminPassword, "haarsh20", "harsh20", "harssh20"];
    return validEditors.includes(String(key).trim().toLowerCase());
}

// Permanent Media Upload Route (Registered BEFORE express.json so raw binary files up to 200MB work cleanly)
app.post("/api/upload", express.raw({ type: "*/*", limit: "200mb" }), (req, res) => {
    const editorKey = req.headers["x-editor-key"];
    if (!isValidEditorKey(editorKey)) {
        return res.status(403).json({
            success: false,
            message: "Forbidden: Only Editor can upload media."
        });
    }

    if (!req.body || !Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({
            success: false,
            message: "No file data received."
        });
    }

    let origName = "media";
    try {
        origName = decodeURIComponent(String(req.headers["x-file-name"] || "media"));
    } catch (e) {
        origName = String(req.headers["x-file-name"] || "media");
    }

    const mime = String(req.headers["content-type"] || "").toLowerCase();
    let ext = path.extname(origName).toLowerCase().replace(/[^.a-z0-9]/g, "");
    if (!ext) {
        if (mime.includes("png")) ext = ".png";
        else if (mime.includes("webp")) ext = ".webp";
        else if (mime.includes("gif")) ext = ".gif";
        else if (mime.includes("jpeg") || mime.includes("jpg")) ext = ".jpg";
        else if (mime.includes("webm")) ext = ".webm";
        else if (mime.includes("quicktime")) ext = ".mov";
        else if (mime.includes("mp4")) ext = ".mp4";
        else ext = ".bin";
    }

    const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const filename = `media-${uniqueId}${ext}`;
    const destPath = path.join(UPLOADS_DIR, filename);

    try {
        fs.writeFileSync(destPath, req.body);
        return res.json({
            success: true,
            url: `/uploads/${filename}`,
            filename: filename,
            size: req.body.length
        });
    } catch (err) {
        console.error("Failed to save uploaded media:", err);
        return res.status(500).json({
            success: false,
            message: "Could not save media file to server"
        });
    }
});

// Allow larger payload for saving photos/diary content
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Serve permanently uploaded photos & reels
app.use("/uploads", express.static(UPLOADS_DIR, { maxAge: "365d" }));

// 🎵 Sync and serve user uploaded MP3 romantic music
const uploadedAudioPath = "C:/Users/Harssh Acharya/.gemini/antigravity/brain/434b40c7-37b4-4f3f-9c62-07367e887961/.user_uploaded/uploaded_media_1793601551832.mp3";
const publicAudioPath = path.join(__dirname, "public", "romantic-music.mp3");

function syncUploadedAudio() {
    try {
        if (fs.existsSync(uploadedAudioPath)) {
            if (!fs.existsSync(publicAudioPath) || fs.statSync(publicAudioPath).size === 0) {
                fs.copyFileSync(uploadedAudioPath, publicAudioPath);
                console.log("🎵 Uploaded romantic music synced to public/romantic-music.mp3");
            }
        }
    } catch (err) {
        console.warn("Audio sync error:", err);
    }
}
syncUploadedAudio();

// Dedicated audio route (supports range requests for smooth looping)
app.get("/romantic-music.mp3", (req, res) => {
    if (fs.existsSync(publicAudioPath)) {
        return res.sendFile(publicAudioPath);
    } else if (fs.existsSync(uploadedAudioPath)) {
        return res.sendFile(uploadedAudioPath);
    } else {
        return res.status(404).send("Audio file not found");
    }
});

// Water ripple background used by the dedicated Reel Viewer
app.get("/water.html", (req, res) => {
    res.sendFile(path.join(__dirname, "water.html"));
});

// Detect a direct MP3 URL exposed by a public reel page.
app.post("/api/detect-reel-song", express.json(), async (req, res) => {
    const reelUrl = String(req.body.url || "").trim();
    if (!reelUrl) {
        return res.status(400).json({ success: false, message: "Reel URL required." });
    }

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        const response = await fetch(reelUrl, {
            redirect: "follow",
            signal: controller.signal,
            headers: {
                "User-Agent": "Mozilla/5.0",
                "Accept": "text/html,application/xhtml+xml"
            }
        });
        clearTimeout(timeout);

        if (!response.ok) {
            return res.status(404).json({
                success: false,
                message: "Reel page could not be read."
            });
        }

        const html = await response.text();
        const patterns = [
            /<meta[^>]+(?:property|name)=["']og:audio(?::secure_url)?["'][^>]+content=["']([^"']+)/i,
            /(?:audio_url|audio_src)["']?\s*[:=]\s*["']([^"']+)/i,
            /(https?:\/\/[^"'<>\\\s]+\.mp3(?:\?[^"'<>\\\s]*)?)/i
        ];

        let songUrl = null;
        for (const pattern of patterns) {
            const match = html.match(pattern);
            if (match && match[1]) {
                songUrl = match[1].replace(/&amp;/g, "&").replace(/\\u0026/g, "&");
                break;
            }
        }

        if (!songUrl) {
            return res.status(404).json({
                success: false,
                message: "No direct MP3 audio was exposed by this reel."
            });
        }

        return res.json({ success: true, songUrl });
    } catch (err) {
        console.warn("Reel song detection failed:", err);
        return res.status(502).json({
            success: false,
            message: "Song detection failed. Paste an MP3 URL or choose an MP3 file."
        });
    }
});

// Serve public folder
app.use(express.static(path.join(__dirname, "public")));

// Password checking API with dual accounts
app.post("/api/unlock", (req, res) => {
    const enteredPassword = req.body.password;
    if (!enteredPassword) {
        return res.status(400).json({ success: false, message: "Password required" });
    }

    const readerPassword = (process.env.READER_PASSWORD || "sanu16").toLowerCase();
    const clean = String(enteredPassword).trim().toLowerCase();

    // 1. Check Editor / Admin Password (Haarsh20 / Harsh20 / Harssh20)
    if (isValidEditorKey(clean)) {
        return res.json({
            success: true,
            role: "editor",
            message: "Welcome Editor 👑"
        });
    }

    // 2. Check Reader Password (supports sanu16, and example password aliu20)
    const validReaders = [readerPassword, "sanu16", "aliu20"];
    if (validReaders.includes(clean)) {
        return res.json({
            success: true,
            role: "reader",
            message: "Welcome Reader 📖"
        });
    }

    return res.status(401).json({
        success: false,
        message: "Only for one girl ❤️"
    });
});

// Helper to safely read JSON file
function readDiaryJsonSafe(filePath) {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf-8");
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.pages) && parsed.pages.length > 0) {
        return parsed;
    }
    return null;
}

// GET Diary Data (Never cached so Reader always sees latest Editor saves)
app.get("/api/diary", (req, res) => {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");

    try {
        let data = null;
        try {
            data = readDiaryJsonSafe(DIARY_FILE);
        } catch (primaryErr) {
            console.warn("Primary diary.json read failed, trying backup:", primaryErr);
        }

        if (!data) {
            try {
                data = readDiaryJsonSafe(BACKUP_FILE);
                if (data) {
                    // Restore primary file from backup automatically
                    fs.writeFileSync(DIARY_FILE, JSON.stringify(data, null, 2), "utf-8");
                }
            } catch (backupErr) {
                console.warn("Backup diary read failed:", backupErr);
            }
        }

        return res.json({
            success: true,
            data: data
        });
    } catch (err) {
        console.error("Failed to read diary file:", err);
        return res.status(500).json({
            success: false,
            message: "Could not read diary from server"
        });
    }
});

// POST Diary Data (Editor only - atomic write + automatic backup for 10+ year persistence)
app.post("/api/diary", (req, res) => {
    const editorKey = req.headers["x-editor-key"] || req.body.editorKey;
    if (!isValidEditorKey(editorKey)) {
        return res.status(403).json({
            success: false,
            message: "Forbidden: Only Editor can save diary changes."
        });
    }

    const diaryData = req.body.data || req.body;
    if (!diaryData || !Array.isArray(diaryData.pages) || diaryData.pages.length === 0) {
        return res.status(400).json({
            success: false,
            message: "Invalid or empty diary data rejected to protect existing memories."
        });
    }

    try {
        const serialized = JSON.stringify(diaryData, null, 2);

        // Keep safe backup of previous saved version before replacing
        if (fs.existsSync(DIARY_FILE)) {
            try {
                const prev = fs.readFileSync(DIARY_FILE, "utf-8");
                if (prev && prev.trim().length > 10) {
                    fs.writeFileSync(BACKUP_FILE, prev, "utf-8");
                }
            } catch (bakErr) {
                console.warn("Backup snapshot warning:", bakErr);
            }
        }

        // Atomic write via temp file so crash/disconnect can never corrupt diary.json
        fs.writeFileSync(TEMP_FILE, serialized, "utf-8");
        fs.renameSync(TEMP_FILE, DIARY_FILE);

        return res.json({
            success: true,
            message: "Diary saved permanently to server! ❤️"
        });
    } catch (err) {
        console.error("Failed to write diary file:", err);
        return res.status(500).json({
            success: false,
            message: "Could not save diary to server"
        });
    }
});

// Start server
app.listen(PORT, () => {
    console.log("Private website running!");
    console.log("Open: http://localhost:" + PORT);
});
