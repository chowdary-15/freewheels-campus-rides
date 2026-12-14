// backend/server.js
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');
const http = require('http');
const socketIo = require('socket.io');

dotenv.config({ quiet: true });

const isProd = process.env.NODE_ENV === 'production';

// ── Fail fast on missing configuration in production ──────────────
if (isProd) {
  const missing = ['JWT_SECRET', 'MONGODB_URI', 'ADMIN_KEY'].filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`❌ Missing required environment variables: ${missing.join(', ')}`);
    process.exit(1);
  }
}

const connectDB = require('./config/db');
const { getJwtSecret, verifyToken } = require('./config/jwt');
const sanitize = require('./middleware/sanitize');

try { getJwtSecret(); } catch (e) { console.error('❌', e.message); process.exit(1); }

const app = express();
const server = http.createServer(app);

// ==========================================
// 1. SECURITY HEADERS, CORS
// ==========================================
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

const allowedOrigins = [
  ...(process.env.FRONTEND_URL || '').split(',').map((o) => o.trim().replace(/\/$/, '')),
  ...(isProd ? [] : ['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173', 'http://127.0.0.1:3000']),
].filter(Boolean);

if (isProd && allowedOrigins.length === 0) {
  console.warn('⚠️  FRONTEND_URL is not set: every browser origin will be rejected by CORS.');
}

// Requests without an Origin header (mobile apps, curl, server-to-server) are allowed;
// browsers must come from an allowed origin.
const originCheck = (origin, callback) => {
  if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
  return callback(new Error('Not allowed by CORS'));
};

app.use(cors({
  origin: originCheck,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ==========================================
// 2. BODY PARSERS (large limit only where images are uploaded)
// ==========================================
const bigJson = express.json({ limit: '25mb' });
app.use('/api/kyc', bigJson);
app.use('/api/auth/register', bigJson);
app.use('/api/incidents', bigJson);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ limit: '1mb', extended: true }));
app.use(sanitize);   // strips $operators and dotted keys (NoSQL injection)

// General rate limit for the whole API (auth has its own, stricter one)
app.use('/api', rateLimit({
  windowMs: 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 100000 : 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many requests. Please slow down.' },
}));

// ==========================================
// 3. REQUEST LOGGING (path only - never query strings, tokens or bodies)
// ==========================================
if (process.env.NODE_ENV !== 'test') {
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      console.log(`[${new Date().toISOString()}] ${req.method} ${req.baseUrl}${req.path} ${res.statusCode} ${Date.now() - start}ms`);
    });
    next();
  });
}

// ==========================================
// 4. SOCKET.IO (JWT-authenticated)
// ==========================================
const io = socketIo(server, {
  cors: { origin: originCheck, methods: ["GET", "POST"], credentials: true },
  transports: ['websocket', 'polling'],
  pingTimeout: 60000,
  pingInterval: 25000,
  maxHttpBufferSize: 1e6
});

global.io = io;
app.set("io", io);

io.engine.on("connection_error", (err) => {
  console.log('Socket.IO Connection Error:', { code: err.code, message: err.message });
});

const User = require('./users/users.model');
const Chat = require('./chat/chat.model');
const { canAccessRide } = require('./middleware/rideAccess');

const collegeKey = (college) => `college-${String(college).trim().toLowerCase().replace(/\s+/g, '-')}`;

// Authenticate every socket from the JWT in handshake.auth.token.
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication required'));
    const decoded = verifyToken(token);
    const user = await User.findById(decoded.userId).select('name role college suspended blocked passwordChangedAt');
    if (!user || user.suspended || user.blocked) return next(new Error('Not authorized'));
    if (user.passwordChangedAt && decoded.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
      return next(new Error('Session expired'));
    }
    socket.user = { id: String(user._id), name: user.name, role: user.role, college: user.college };
    next();
  } catch (err) {
    next(new Error('Invalid or expired token'));
  }
});

const connectedUsers = new Map(); // userId -> Set(socketId)

io.on("connection", (socket) => {
  const { id: userId, role, college, name } = socket.user;

  if (!connectedUsers.has(userId)) connectedUsers.set(userId, new Set());
  connectedUsers.get(userId).add(socket.id);

  // Rooms are decided by the server from the verified identity.
  socket.join(`user-${userId}`);
  if (role === 'admin') socket.join('admins');
  if (role === 'provider' || role === 'both') { socket.join(`provider-${userId}`); socket.join('providers'); }
  if (role === 'seeker' || role === 'both') socket.join('seekers');

  socket.emit('connected', { socketId: socket.id, userId, timestamp: new Date().toISOString() });

  // Kept for backwards compatibility with older clients: identity comes from the token, not the payload.
  socket.on('authenticate', () => socket.emit('authenticated', { success: true, userId, userType: role }));
  socket.on('join-provider', () => {});
  socket.on('join-user', () => {});

  socket.on("join-ride", async (rideId) => {
    try {
      if (await canAccessRide(socket.user, rideId)) {
        socket.join(`ride-${rideId}`);
      } else {
        socket.emit('ride-error', { rideId, message: 'You are not part of this ride' });
      }
    } catch (e) { console.error('join-ride error:', e.message); }
  });

  // ── Community chat (college-scoped) ──────────────────────────
  socket.on("join-college-chat", () => {
    if (!college) {
      socket.emit('college-chat-error', { message: 'College not found for user' });
      return;
    }
    const room = collegeKey(college);
    socket.join(room);
    socket.collegeRoom = room;
    socket.emit('college-chat-joined', { college, room });
  });

  socket.on("send-community-message", (data) => {
    const message = String(data?.message ?? '').trim().slice(0, 1000);
    if (!message) return;
    if (!college) return socket.emit('college-chat-error', { message: 'Unauthorized: college not found' });
    const room = collegeKey(college);
    if (!socket.rooms.has(room)) {
      return socket.emit('college-chat-error', { message: 'You are not in this college room' });
    }
    io.to(room).emit("receive-community-message", {
      senderId: userId, senderName: name, college, message, createdAt: new Date().toISOString(),
    });
  });

  // ── Ride chat ─────────────────────────────────────────────────
  socket.on("send-message", async (data) => {
    try {
      const rideId = data?.rideId;
      const message = String(data?.message ?? '').trim().slice(0, 1000);
      if (!message) return;
      if (!(await canAccessRide(socket.user, rideId))) {
        return socket.emit('chat-error', { message: 'You can only chat within your own rides' });
      }
      const chat = await Chat.create({ rideId, sender: userId, message });
      io.to(`ride-${rideId}`).emit("receive-message", {
        rideId, senderId: userId, message, createdAt: chat.createdAt
      });
    } catch (error) {
      console.error("Chat error:", error.message);
    }
  });

  socket.on("disconnect", () => {
    const set = connectedUsers.get(userId);
    if (set) {
      set.delete(socket.id);
      if (set.size === 0) connectedUsers.delete(userId);
    }
  });
});

// ==========================================
// 5. HEALTH ROUTES
// ==========================================
app.get('/', (req, res) => {
  res.json({ message: 'FreeWheels API is running!', timestamp: new Date().toISOString() });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    database: mongoose.connection.readyState === 1 ? 'Connected' : 'Disconnected',
  });
});

// ==========================================
// 6. ROUTES
// ==========================================
app.use('/api/auth', require('./auth/auth.routes'));
app.use('/api/users', require('./users/users.routes'));
app.use('/api/location', require('./location/location.routes'));
app.use('/api/ride', require('./rides/rides.routes'));
app.use('/api/booking', require('./bookings/bookings.routes'));
app.use('/api/ratings', require('./ratings/ratings.routes'));
app.use('/api/kyc', require('./kyc/kyc.routes'));
app.use('/api/tracking', require('./tracking/tracking.routes'));
app.use('/api/chat', require('./chat/chat.routes'));
app.use('/api/admin', require('./admin/admin.routes'));
app.use('/api/alerts', require('./alerts/alerts.routes'));
app.use('/api/sos', require('./sos/sos.routes'));
app.use('/api/incidents', require('./incidents/incidents.routes'));
app.use('/api/notifications', require('./notifications/notifications.routes'));
app.use('/api/community', require('./community/community.routes'));

// ==========================================
// 7. ERROR HANDLERS
// ==========================================
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ message: 'Origin not allowed' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request body too large' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Malformed JSON body' });
  }
  console.error('❌ Error:', err.message);
  res.status(500).json({ message: isProd ? 'Internal server error' : err.message });
});

// ==========================================
// 8. START SERVER (only when run directly, so tests can import the app)
// ==========================================
if (require.main === module) {
  connectDB();
  mongoose.connection.once('open', () => {
    const { processAllAlerts } = require('./alerts/alerts.controller');
    setInterval(processAllAlerts, 15 * 60 * 1000).unref();
  });
  const PORT = process.env.PORT || 5000;
  server.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
}

module.exports = { app, server, io };
