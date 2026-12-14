// Stores KYC document images. With Cloudinary configured they are uploaded as
// *authenticated* assets (no public URL exists); otherwise they stay in MongoDB as data URLs.
// Either way they are only ever served through the authenticated /api/kyc/document endpoint.
const axios = require('axios');

const MAX_BYTES = 6 * 1024 * 1024;
const DATA_URL = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;

const cloudinaryConfigured = () =>
  !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);

function validateImage(value) {
  if (typeof value !== 'string' || !value) return 'must be an image';
  if (value.startsWith('cld:')) return null; // already stored
  if (!DATA_URL.test(value)) return 'must be a PNG, JPG or WEBP image';
  if (Math.floor((value.length * 3) / 4) > MAX_BYTES) return 'is too large (max 6 MB)';
  return null;
}

async function storeDocument(value, userId, docType) {
  if (!value) return null;
  if (value.startsWith('cld:')) return value;
  if (!cloudinaryConfigured()) return value; // fallback: keep data URL in the database
  const cloudinary = require('./cloudinary');
  const result = await cloudinary.uploader.upload(value, {
    folder: 'kyc_documents',
    type: 'authenticated',
    resource_type: 'image',
    public_id: `${userId}_${docType}_${Date.now()}`,
  });
  return `cld:${result.public_id}`;
}

// Returns { buffer, contentType } for a stored value.
async function loadDocument(stored) {
  if (stored.startsWith('data:image')) {
    const m = stored.match(/^data:(image\/[a-z+.-]+);base64,(.*)$/s);
    if (!m) throw new Error('Corrupt document');
    return { buffer: Buffer.from(m[2], 'base64'), contentType: m[1] };
  }
  if (stored.startsWith('cld:')) {
    const cloudinary = require('./cloudinary');
    const url = cloudinary.url(stored.slice(4), {
      type: 'authenticated', sign_url: true, secure: true, resource_type: 'image',
    });
    const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000 });
    return { buffer: Buffer.from(r.data), contentType: r.headers['content-type'] || 'image/jpeg' };
  }
  throw new Error('Unsupported document format');
}

// What the API exposes instead of raw document data: an authenticated path per document.
function documentPaths(user) {
  const d = user.kycDocuments || {};
  const id = user._id || user.id;
  const path = (t) => (d[t] ? `/api/kyc/document/${id}/${t}` : null);
  return {
    aadhar: path('aadhar'),
    collegeIdCard: path('collegeIdCard'),
    drivingLicense: path('drivingLicense'),
    selfie: path('selfie'),
    vehiclePhoto: path('vehiclePhoto'),
    vehicleNumber: d.vehicleNumber || null,
    vehicleType: d.vehicleType || null,
  };
}

// A user object that is safe to send to a client (no document payloads).
function publicUser(user) {
  const obj = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  delete obj.password;
  delete obj.resetPasswordToken;
  delete obj.resetPasswordExpire;
  obj.kycDocuments = documentPaths(user);
  return obj;
}

module.exports = { validateImage, storeDocument, loadDocument, documentPaths, publicUser, cloudinaryConfigured };
