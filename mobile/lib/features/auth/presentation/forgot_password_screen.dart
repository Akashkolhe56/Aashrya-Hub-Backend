import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../theme/app_theme.dart';

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _idCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();
  final _newPassCtrl = TextEditingController();
  bool _otpSent = false;
  String? _demoOtp;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _idCtrl.dispose();
    _otpCtrl.dispose();
    _newPassCtrl.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final api = ref.read(apiClientProvider);
      final target = _idCtrl.text.trim();
      final targetType = target.contains('@') ? 'EMAIL' : 'PHONE';
      final res = await api.post('/auth/forgot-password', data: {
        'targetType': targetType,
        'targetValue': target,
      });
      if (mounted) {
        setState(() {
          _otpSent = true;
          _demoOtp = res['demoOtp'] as String?;
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reset() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final api = ref.read(apiClientProvider);
      final target = _idCtrl.text.trim();
      final targetType = target.contains('@') ? 'EMAIL' : 'PHONE';
      await api.post('/auth/reset-password', data: {
        'targetType': targetType,
        'targetValue': target,
        'code': _otpCtrl.text.trim(),
        'newPassword': _newPassCtrl.text,
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Password reset successful.')),
        );
        context.go('/login');
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Reset Password')),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_error != null) ...[
                    Text(_error!, style: const TextStyle(color: AppColors.danger)),
                    const SizedBox(height: 12),
                  ],
                  if (!_otpSent) ...[
                    TextField(
                      controller: _idCtrl,
                      decoration: const InputDecoration(labelText: 'Registered Email or Phone'),
                    ),
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: _busy ? null : _sendOtp,
                      child: const Text('Send Reset OTP'),
                    ),
                  ] else ...[
                    if (_demoOtp != null) ...[
                      Text('Dev OTP: $_demoOtp', style: const TextStyle(color: AppColors.teal)),
                      const SizedBox(height: 10),
                    ],
                    TextField(
                      controller: _otpCtrl,
                      decoration: const InputDecoration(labelText: 'OTP Code'),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _newPassCtrl,
                      obscureText: true,
                      decoration: const InputDecoration(labelText: 'New Password'),
                    ),
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: _busy ? null : _reset,
                      child: const Text('Update Password'),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
