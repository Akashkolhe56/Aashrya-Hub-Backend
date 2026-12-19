import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/formatters.dart';
import '../../../shared/models/domain_models.dart';
import '../../../shared/widgets/app_widgets.dart';
import '../../../theme/app_theme.dart';

final depositsListProvider = FutureProvider.autoDispose<List<DepositModel>>((ref) async {
  final user = ref.read(authNotifierProvider).user;
  final endpoint = user?.role == UserRole.tenant ? '/deposits/my' : '/deposits';
  final res = await ref.read(apiClientProvider).get(endpoint);
  final raw = (res['items'] as List<dynamic>?) ?? (res['deposits'] as List<dynamic>?) ?? const [];
  return raw.map((e) => DepositModel.fromJson(e as Map<String, dynamic>)).toList();
});

class DepositsLedgerScreen extends ConsumerStatefulWidget {
  const DepositsLedgerScreen({super.key});

  @override
  ConsumerState<DepositsLedgerScreen> createState() => _DepositsLedgerScreenState();
}

class _DepositsLedgerScreenState extends ConsumerState<DepositsLedgerScreen> {
  Future<void> _openDepositDetail(DepositModel dep, bool isOwner) async {
    DepositModel detail = dep;
    try {
      final res = await ref.read(apiClientProvider).get('/deposits/${dep.id}');
      detail = DepositModel.fromJson((res['deposit'] as Map<String, dynamic>?) ?? const {});
    } catch (_) {}

    if (!mounted) return;
    final amtCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    String txType = 'RECEIVED';

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) => Padding(
          padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      detail.propertyName ?? 'Security Deposit',
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                    ),
                    const StatusBadge(status: 'LIABILITY'),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  'Held Available: ${formatInrFromPaise(detail.availableHeldPaise)} (Expected ${formatInrFromPaise(detail.expectedAmountPaise)})',
                  style: const TextStyle(fontWeight: FontWeight.w600, color: AppColors.teal),
                ),
                const SizedBox(height: 12),
                const Text('Transaction Audit History', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                if (detail.transactions.isEmpty)
                  const Text('No deposit transactions recorded yet.', style: TextStyle(color: AppColors.slate))
                else
                  ...detail.transactions.map(
                    (t) => Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(child: Text('${t.transactionType}: ${t.description}')),
                          Text(formatInrFromPaise(t.amountPaise),
                              style: const TextStyle(fontWeight: FontWeight.w600)),
                        ],
                      ),
                    ),
                  ),
                if (isOwner) ...[
                  const Divider(height: 24),
                  const Text('Record Deposit Entry', style: TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    value: txType,
                    decoration: const InputDecoration(labelText: 'Entry Type'),
                    items: const [
                      DropdownMenuItem(value: 'RECEIVED', child: Text('Deposit Received')),
                      DropdownMenuItem(value: 'DEDUCTION', child: Text('Deduction')),
                      DropdownMenuItem(value: 'DAMAGE_CHARGE', child: Text('Damage Charge')),
                      DropdownMenuItem(value: 'REFUND', child: Text('Refund to Tenant')),
                    ],
                    onChanged: (v) => setSheetState(() => txType = v ?? 'RECEIVED'),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: amtCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: 'Amount (₹)'),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: descCtrl,
                    decoration: const InputDecoration(labelText: 'Description / Reason'),
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: () async {
                      final rupees = num.tryParse(amtCtrl.text.trim()) ?? 0;
                      if (rupees <= 0 || descCtrl.text.trim().length < 3) return;
                      try {
                        final res = await ref.read(apiClientProvider).post(
                          '/deposits/${detail.id}/transactions',
                          data: {
                            'transactionType': txType,
                            'amountPaise': (rupees * 100).round(),
                            'description': descCtrl.text.trim(),
                            'paymentMethod': 'BANK_TRANSFER',
                          },
                        );
                        setSheetState(() {
                          detail = DepositModel.fromJson((res['deposit'] as Map<String, dynamic>?) ?? const {});
                        });
                        amtCtrl.clear();
                        descCtrl.clear();
                        ref.invalidate(depositsListProvider);
                      } on ApiException catch (e) {
                        if (ctx.mounted) {
                          ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.message)));
                        }
                      }
                    },
                    child: const Text('Record Deposit Transaction'),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isOwner = ref.watch(authNotifierProvider).user?.role == UserRole.owner;
    final asyncDeposits = ref.watch(depositsListProvider);
    final isOffline = ref.watch(isOfflineProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Security Deposit Ledger')),
      body: Column(
        children: [
          if (isOffline) OfflineBanner(onRetry: () => ref.invalidate(depositsListProvider)),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () => ref.refresh(depositsListProvider.future),
              child: asyncDeposits.when(
                loading: () => const LoadingStateView(label: 'Loading security deposits…'),
                error: (err, _) => ListView(
                  padding: const EdgeInsets.all(16),
                  children: [ErrorStateCard(error: err, onRetry: () => ref.invalidate(depositsListProvider))],
                ),
                data: (items) {
                  if (items.isEmpty) {
                    return ListView(
                      padding: const EdgeInsets.all(16),
                      children: const [
                        EmptyStateCard(
                          title: 'No security deposit records',
                          description: 'Security deposits are tracked strictly as liability accounts separate from rent.',
                        ),
                      ],
                    );
                  }
                  return ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: items.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (_, idx) {
                      final d = items[idx];
                      return Card(
                        child: ListTile(
                          title: Text('${d.propertyName ?? 'Property'} · ${d.unitNumber ?? ''}',
                              style: const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Text(
                            'Held: ${formatInrFromPaise(d.availableHeldPaise)} · Refunded: ${formatInrFromPaise(d.refundedAmountPaise)}',
                          ),
                          trailing: StatusBadge(status: d.status),
                          onTap: () => _openDepositDetail(d, isOwner),
                        ),
                      );
                    },
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}
