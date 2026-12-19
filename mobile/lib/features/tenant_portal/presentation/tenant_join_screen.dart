import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/formatters.dart';
import '../../../theme/app_theme.dart';
import 'tenant_home_shell.dart';

class TenantJoinScreen extends ConsumerStatefulWidget {
  const TenantJoinScreen({super.key});

  @override
  ConsumerState<TenantJoinScreen> createState() => _TenantJoinScreenState();
}

class _TenantJoinScreenState extends ConsumerState<TenantJoinScreen> {
  final _codeCtrl = TextEditingController();
  Map<String, dynamic>? _preview;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _codeCtrl.dispose();
    super.dispose();
  }

  Future<void> _lookup() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await ref
          .read(apiClientProvider)
          .get('/invitations/preview/${Uri.encodeComponent(_codeCtrl.text.trim())}');
      if (mounted) setState(() => _preview = res);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _preview = null;
          _error = e.message;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitJoin() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(apiClientProvider).post('/invitations/join', data: {
        'invitationCode': _codeCtrl.text.trim(),
        'joiningDate': DateTime.now().toIso8601String().substring(0, 10),
        'occupantsCount': 1,
      });
      ref.invalidate(tenantTenanciesProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Joining request submitted to Owner!')),
        );
        context.go('/tenant');
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final prop = (_preview?['property'] as Map<String, dynamic>?) ?? const {};
    final unit = (_preview?['unit'] as Map<String, dynamic>?) ?? const {};

    return Scaffold(
      appBar: AppBar(title: const Text('Join With Invitation ID')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_error != null) ...[
                      Text(_error!, style: const TextStyle(color: AppColors.danger)),
                      const SizedBox(height: 12),
                    ],
                    TextField(
                      controller: _codeCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Owner Invitation ID',
                        hintText: 'INV-XXXXXXXX',
                      ),
                    ),
                    const SizedBox(height: 12),
                    FilledButton(
                      onPressed: _busy ? null : _lookup,
                      child: const Text('Verify Invitation'),
                    ),
                  ],
                ),
              ),
            ),
            if (_preview != null) ...[
              const SizedBox(height: 16),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        (prop['name'] as String?) ?? '',
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 4),
                      Text('Unit ${((unit['unitCode'] ?? unit['unitNumber']) as String?) ?? ''}'),
                      const SizedBox(height: 8),
                      Text(
                        'Rent: ${formatInrFromPaise((unit['monthlyRentPaise'] as num?)?.toInt())}',
                      ),
                      Text(
                        'Deposit: ${formatInrFromPaise((unit['securityDepositPaise'] as num?)?.toInt())}',
                      ),
                      const SizedBox(height: 16),
                      FilledButton(
                        onPressed: _busy ? null : _submitJoin,
                        child: const Text('Submit Joining Request'),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
