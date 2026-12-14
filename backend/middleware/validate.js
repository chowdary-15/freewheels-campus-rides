// Thin wrapper around express-validator: runs the chains and returns 400 with the first message.
const { validationResult } = require('express-validator');

module.exports = (chains) => [
  ...chains,
  (req, res, next) => {
    const result = validationResult(req);
    if (result.isEmpty()) return next();
    const first = result.array({ onlyFirstError: true })[0];
    return res.status(400).json({ message: first.msg, field: first.path });
  },
];
