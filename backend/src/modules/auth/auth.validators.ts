import { z } from 'zod';

const emailSchema = z.string().trim().email('Provide a valid email address').toLowerCase();
const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[1-9]\d{7,14}$/, 'Provide a valid phone number in E.164 format (e.g. +919876543210)');

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/\d/, 'Password must contain at least one number');

export const registerSchema = z
  .object({
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
    password: passwordSchema,
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
    role: z.enum(['OWNER', 'TENANT']),
    verificationChannel: z.enum(['EMAIL', 'PHONE']).optional(),
    businessName: z.string().trim().max(150).optional(),
    clientType: z.enum(['web', 'mobile']).default('web'),
    deviceName: z.string().trim().max(100).optional()
  })
  .refine((data) => Boolean(data.email || data.phone), {
    message: 'Either email or phone is required',
    path: ['email']
  })
  .refine(
    (data) => {
      if (data.verificationChannel === 'EMAIL') return Boolean(data.email);
      if (data.verificationChannel === 'PHONE') return Boolean(data.phone);
      return true;
    },
    {
      message: 'Selected verificationChannel requires the corresponding email or phone',
      path: ['verificationChannel']
    }
  );

export const sendOtpSchema = z
  .object({
    targetType: z.enum(['EMAIL', 'PHONE']),
    targetValue: z.string().trim().min(3),
    purpose: z.enum(['REGISTER', 'LOGIN', 'RESET_PASSWORD', 'VERIFY_CONTACT'])
  })
  .superRefine((data, ctx) => {
    const schema = data.targetType === 'EMAIL' ? emailSchema : phoneSchema;
    const res = schema.safeParse(data.targetValue);
    if (!res.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetValue'],
        message: res.error.issues[0]?.message ?? 'Invalid target value'
      });
    }
  });

export const verifyOtpSchema = z
  .object({
    targetType: z.enum(['EMAIL', 'PHONE']),
    targetValue: z.string().trim().min(3),
    purpose: z.enum(['REGISTER', 'LOGIN', 'RESET_PASSWORD', 'VERIFY_CONTACT']),
    code: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code'),
    clientType: z.enum(['web', 'mobile']).default('web'),
    deviceName: z.string().trim().max(100).optional()
  });

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(3, 'Email or phone is required'),
    password: z.string().min(1, 'Password is required'),
    clientType: z.enum(['web', 'mobile']).default('web'),
    deviceName: z.string().trim().max(100).optional(),
    devicePlatform: z.enum(['WEB', 'ANDROID', 'IOS', 'API']).optional()
  });

export const superAdminLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
  clientType: z.enum(['web', 'mobile']).default('web'),
  deviceName: z.string().trim().max(100).optional()
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(20).optional(),
  clientType: z.enum(['web', 'mobile']).default('web')
});

export const forgotPasswordSchema = z.object({
  targetType: z.enum(['EMAIL', 'PHONE']),
  targetValue: z.string().trim().min(3)
});

export const resetPasswordSchema = z.object({
  targetType: z.enum(['EMAIL', 'PHONE']),
  targetValue: z.string().trim().min(3),
  code: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code'),
  newPassword: passwordSchema
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  businessName: z.string().trim().max(150).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(20).optional(),
  address: z.string().trim().max(250).optional(),
  emergencyContactName: z.string().trim().max(120).optional(),
  emergencyContactPhone: phoneSchema.optional(),
  occupation: z.string().trim().max(120).optional(),
  permanentAddress: z.string().trim().max(250).optional()
});

export const sessionIdParamsSchema = z.object({
  sessionId: z.string().trim().min(3)
});
