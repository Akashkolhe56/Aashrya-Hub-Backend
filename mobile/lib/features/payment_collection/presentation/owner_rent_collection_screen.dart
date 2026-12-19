import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/formatters.dart';
import '../../../shared/models/domain_models.dart';
import '../../../shared/widgets/app_widgets.dart';
import '../../../theme/app_theme.dart';

final ownerPaymentCollectionProvider = FutureProvider.autoDispose<
    ({String provider, bool isDemoMode, GatewayAccountModel? account, String? note})>((ref) async {
  final res = await ref.read(apiClientProvider).get('/payment-collection/status');
  final rawAcc = res['account'] as Map<String, dynamic>?;
  return (
    provider: (res['configuredProvider'] as String?) ?? 'UNKNOWN',
    isDemoMode: res['isDemoMode'] == true,
    account: rawAcc != null ? GatewayAccountModel.fromJson(rawAcc) : null,
    note: res['note'] as String?,
  );
});

final ownerSettlementsProvider = FutureProvider.autoDispose<List<SettlementRecordModel>>((ref) async {
  final res = await ref.read(apiClientProvider).get('/payment-collection/settlements');
  final raw = (res['settlements'] as List<dynamic>?) ?? const [];
  return raw.map((e) => SettlementRecordModel.fromJson(e as Map<String, dynamic>)).toList();
});

class OwnerRentCollectionScreen extends ConsumerStatefulWidget {
  const OwnerRentCollectionScreen({super.key});

  @override
  ConsumerState<OwnerRentCollectionScreen> createState() => _OwnerRentCollectionScreenState();
}

class _OwnerRentCollectionScreenState extends ConsumerState<OwnerRentCollectionScreen> {
  final _holderCtrl = TextEditingController();
  final _accCtrl = TextEditingController();
  final _ifscCtrl = TextEditingController();
  final _bankCtrl = TextEditingController();
  final _upiCtrl = TextEditingController();
  bool _saving = false;

  @override
  void dispose() {
    _holderCtrl.dispose();
    _accCtrl.dispose();
    _ifscCtrl.dispose();
    _bankCtrl.dispose();
    _upiCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitSetup() async {
    setState(() => _saving = true);
    try {
      await ref.read(apiClientProvider).post('/payment-collection/setup', data: {
        'accountHolderName': _holderCtrl.text.trim(),
        'bankAccountNumber': _accCtrl.text.trim(),
        'bankIfsc': _ifscCtrl.text.trim().toUpperCase(),
        'bankName': _bankCtrl.text.trim(),
        if (_upiCtrl.text.trim().isNotEmpty) 'upiId': _upiCtrl.text.trim(),
      });
      ref.invalidate(ownerPaymentCollectionProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Settlement account submitted to gateway adapter.')),
        );
      }
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final asyncStatus = ref.watch(ownerPaymentCollectionProvider);
    final asyncSettlements = ref.watch(ownerSettlementsProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Rent Collection & Settlements')),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(ownerPaymentCollectionProvider);
          ref.invalidate(ownerSettlementsProvider);
        },
        child: asyncStatus.when(
          loading: () => const LoadingStateView(label: 'Loading rent collection status…'),
          error: (err, _) => ListView(
            padding: const EdgeInsets.all(16),
            children: [
              ErrorStateCard(error: err, onRetry: () => ref.invalidate(ownerPaymentCollectionProvider)),
            ],
          ),
          data: (status) => ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text('Provider: ${status.provider}',
                              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                          if (status.isDemoMode) const StatusBadge(status: 'DEMO'),
                        ],
                      ),
                      if (status.note != null) ...[
                        const SizedBox(height: 6),
                        Text(status.note!, style: const TextStyle(color: AppColors.slate, fontSize: 12)),
                      ],
                      if (status.account != null) ...[
                        const Divider(height: 24),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(status.account!.accountHolderName,
                                style: const TextStyle(fontWeight: FontWeight.w600)),
                            StatusBadge(status: status.account!.onboardingStatus),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${status.account!.bankName ?? ''} · ****${status.account!.bankAccountLast4 ?? ''} · ${status.account!.bankIfsc ?? ''}',
                        ),
                        if (status.account!.upiId != null) Text('UPI: ${status.account!.upiId}'),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text(
                        'Register / Update Settlement Bank Account (Flow B)',
                        style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _holderCtrl,
                        decoration: const InputDecoration(labelText: 'Account Holder Name'),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _bankCtrl,
                        decoration: const InputDecoration(labelText: 'Bank Name (e.g. HDFC Bank)'),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _accCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(labelText: 'Bank Account Number'),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _ifscCtrl,
                        decoration: const InputDecoration(labelText: 'IFSC Code (e.g. HDFC0000104)'),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _upiCtrl,
                        decoration: const InputDecoration(labelText: 'UPI ID (Optional, e.g. name@bank)'),
                      ),
                      const SizedBox(height: 14),
                      FilledButton(
                        onPressed: _saving ? null : _submitSetup,
                        child: Text(_saving ? 'Submitting…' : 'Save & Onboard Settlement Account'),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              const Text('Settlement Payouts', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
              const SizedBox(height: 8),
              asyncSettlements.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (e, _) => Text(e.toString()),
                data: (rows) => rows.isEmpty
                    ? const EmptyStateCard(
                        title: 'No settlements yet',
                        description: 'Verified Tenant rent payments routed to your gateway account appear here.',
                      )
                    : Column(
                        children: rows
                            .map(
                              (s) => Card(
                                margin: const EdgeInsets.only(bottom: 8),
                                child: ListTile(
                                  title: Text('Net ${formatInrFromPaise(s.netAmountPaise)}'),
                                  subtitle: Text(
                                    'Gross ${formatInrFromPaise(s.grossAmountPaise)} · ${s.provider} · ${formatDateShort(s.settledAt)}',
                                  ),
                                  trailing: StatusBadge(status: s.status),
                                ),
                              ),
                            )
                            .toList(),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
