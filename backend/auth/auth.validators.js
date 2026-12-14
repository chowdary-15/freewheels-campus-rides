const { body } = require('express-validator');
const validate = require('../middleware/validate');

const str = (field, { min = 1, max = 200, label } = {}) =>
  body(field)
    .exists({ checkNull: true }).withMessage(`${label || field} is required`)
    .bail()
    .isString().withMessage(`${label || field} must be text`)
    .bail()
    .trim()
    .isLength({ min, max }).withMessage(`${label || field} must be ${min}-${max} characters`);

const password = (field = 'password') =>
  body(field)
    .exists({ checkNull: true }).withMessage('Password is required')
    .bail()
    .isString().withMessage('Password must be text')
    .bail()
    .isLength({ min: 8, max: 128 }).withMessage('Password must be at least 8 characters long');

exports.register = validate([
  str('name', { max: 100, label: 'Name' }),
  body('email').exists().withMessage('Email is required').bail().isString().withMessage('Email must be text')
    .bail().trim().isEmail().withMessage('A valid email address is required').isLength({ max: 254 }),
  password(),
  body('phone').exists().withMessage('Phone number is required').bail().isString().withMessage('Phone must be text')
    .bail().trim().matches(/^[+\d][\d\s-]{6,17}$/).withMessage('Enter a valid phone number'),
  body('role').isIn(['provider', 'seeker', 'both', 'admin']).withMessage('Invalid role'),
  body('college').optional({ nullable: true }).isString().withMessage('College must be text').isLength({ max: 150 }),
  body('emergencyContact').optional({ nullable: true }).isString().withMessage('Emergency contact must be text').isLength({ max: 120 }),
  body('vehicleNumber').optional({ nullable: true }).isString().withMessage('Vehicle number must be text').isLength({ max: 15 }),
  body('adminKey').optional({ nullable: true }).isString().withMessage('Admin key must be text').isLength({ max: 200 }),
]);

exports.login = validate([
  body('email').exists().withMessage('Email and password are required').bail().isString().withMessage('Email must be text').bail().trim().notEmpty().withMessage('Email and password are required'),
  body('password').exists().withMessage('Email and password are required').bail().isString().withMessage('Password must be text').bail().notEmpty().withMessage('Email and password are required'),
]);

exports.forgot = validate([
  body('email').exists().withMessage('Email is required').bail().isString().withMessage('Email must be text').bail().trim().isLength({ max: 254 }),
]);

exports.reset = validate([
  body('token').optional().isString().withMessage('Invalid reset token').isLength({ max: 200 }),
  password(),
]);
