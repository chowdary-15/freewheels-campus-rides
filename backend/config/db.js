const mongoose = require('mongoose');

const connectDB = async (retry = true) => {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/freewheels';
  try {
    await mongoose.connect(uri);
    console.log('✅ MongoDB connected');
    return true;
  } catch (error) {
    console.error('❌ MongoDB connection failed:', error.message);
    if (!retry) throw error;
    console.log('⏳ Retrying MongoDB connection in 5 seconds...');
    setTimeout(() => connectDB(true), 5000).unref?.();
    return false;
  }
};

module.exports = connectDB;
