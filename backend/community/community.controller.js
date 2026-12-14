const CommunityPost = require('./community.model');
const User = require('../users/users.model');
const { escapeRegex } = require('../config/utils');

// Remove anything that could reveal who wrote an anonymous reply.
const publicReply = (r) => {
  const obj = r && typeof r.toObject === 'function' ? r.toObject() : { ...r };
  if (obj.anonymous) {
    delete obj.author;
    obj.authorName = 'Anonymous';
  }
  return obj;
};
const sameCollege = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// ── GET posts for the requesting user's college ───────────────────
const getPosts = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('college');
    if (!user || !user.college) {
      return res.status(400).json({ message: 'College not found for this user' });
    }

    const posts = await CommunityPost.find({
      college: { $regex: new RegExp(`^${escapeRegex(user.college.trim())}$`, 'i') }
    })
      .populate('author', 'name college')
      .sort({ createdAt: -1 })
      .limit(100);

    // For anonymous posts, strip the author name before sending
    const sanitized = posts.map(p => {
      const obj = p.toObject();
      if (obj.anonymous) {
        obj.author = null;  // hide author identity
      }
      // Sanitize anonymous replies too
      obj.replies = (obj.replies || []).map(publicReply);
      return obj;
    });

    res.json(sanitized);
  } catch (err) {
    console.error('getPosts error:', err.message);
    res.status(500).json({ message: err.message });
  }
};

// ── CREATE a new post ─────────────────────────────────────────────
const createPost = async (req, res) => {
  try {
    const { content, type, anonymous } = req.body;

    const user = await User.findById(req.user.userId).select('name college');
    if (!user || !user.college) {
      return res.status(400).json({ message: 'College not found for this user' });
    }
    if (!content || !String(content).trim()) {
      return res.status(400).json({ message: 'Content is required' });
    }
    if (String(content).trim().length > 500) {
      return res.status(400).json({ message: 'Post is too long (max 500 characters)' });
    }
    if (type && !['tip', 'landmark', 'alert'].includes(type)) {
      return res.status(400).json({ message: 'Invalid post type' });
    }

    const post = await CommunityPost.create({
      author:    req.user.userId,
      college:   user.college,
      type:      type || 'tip',
      content:   String(content).trim(),
      anonymous: !!anonymous
    });

    const populated = await CommunityPost.findById(post._id).populate('author', 'name college');
    const obj = populated.toObject();

    // Strip author identity if anonymous before broadcasting
    const payload = obj.anonymous ? { ...obj, author: null } : obj;

    const io = req.app.get('io');
    if (io) {
      const collegeRoom = `college-${user.college.trim().toLowerCase().replace(/\s+/g, '-')}`;
      io.to(collegeRoom).emit('new-community-post', payload);
    }

    res.status(201).json(payload);
  } catch (err) {
    console.error('createPost error:', err.message);
    res.status(500).json({ message: err.message });
  }
};

// ── TOGGLE like ───────────────────────────────────────────────────
const toggleLike = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('college');
    const post = await CommunityPost.findById(req.params.id).select('college likedBy');
    if (!post) return res.status(404).json({ message: 'Post not found' });
    if (!user || !sameCollege(user.college, post.college)) {
      return res.status(403).json({ message: 'You can only interact with posts from your college' });
    }

    const userId = req.user.userId;
    const alreadyLiked = post.likedBy.some(id => id.toString() === String(userId));

    // Atomic update so concurrent likes cannot drift the counter.
    const updated = alreadyLiked
      ? await CommunityPost.findOneAndUpdate(
          { _id: post._id, likedBy: userId },
          { $pull: { likedBy: userId }, $inc: { likes: -1 } }, { new: true })
      : await CommunityPost.findOneAndUpdate(
          { _id: post._id, likedBy: { $ne: userId } },
          { $addToSet: { likedBy: userId }, $inc: { likes: 1 } }, { new: true });

    const current = updated || await CommunityPost.findById(post._id).select('likes likedBy');
    res.json({ likes: Math.max(0, current.likes), liked: current.likedBy.some(id => id.toString() === String(userId)) });
  } catch (err) {
    console.error('toggleLike error:', err.message);
    res.status(500).json({ message: err.message });
  }
};

// ── ADD a reply ───────────────────────────────────────────────────
const addReply = async (req, res) => {
  try {
    const { content, anonymous } = req.body;
    if (!content || !String(content).trim()) {
      return res.status(400).json({ message: 'Reply content is required' });
    }
    if (String(content).trim().length > 300) {
      return res.status(400).json({ message: 'Reply is too long (max 300 characters)' });
    }

    const user = await User.findById(req.user.userId).select('name college');
    if (!user) return res.status(404).json({ message: 'User not found' });

    const post = await CommunityPost.findById(req.params.id);
    if (!post) return res.status(404).json({ message: 'Post not found' });

    // Enforce same-college for replies
    if (user.college?.trim().toLowerCase() !== post.college?.trim().toLowerCase()) {
      return res.status(403).json({ message: 'You can only reply to posts from your college' });
    }

    const reply = {
      author:     req.user.userId,
      authorName: !!anonymous ? 'Anonymous' : user.name,
      anonymous:  !!anonymous,
      content:    String(content).trim(),
      createdAt:  new Date()
    };

    post.replies.push(reply);
    await post.save();

    const saved = post.replies[post.replies.length - 1];

    const io = req.app.get('io');
    if (io) {
      const collegeRoom = `college-${post.college.trim().toLowerCase().replace(/\s+/g, '-')}`;
      io.to(collegeRoom).emit('new-community-reply', { postId: post._id, reply: publicReply(saved) });
    }

    res.status(201).json(publicReply(saved));
  } catch (err) {
    console.error('addReply error:', err.message);
    res.status(500).json({ message: err.message });
  }
};

module.exports = { getPosts, createPost, toggleLike, addReply };
