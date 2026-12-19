import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/formatters.dart';
import '../../../shared/models/domain_models.dart';
import '../../../shared/widgets/app_widgets.dart';
import '../../../theme/app_theme.dart';

class OwnerOperationsTab extends ConsumerStatefulWidget {
  const OwnerOperationsTab({super.key});

  @override
  ConsumerState<OwnerOperationsTab> createState() => _OwnerOperationsTabState();
}

class _OwnerOperationsTabState extends ConsumerState<OwnerOperationsTab> {
  final _aiCtrl = TextEditingController();
  String? _aiResponse;
  bool _aiBusy = false;

  List<TenancyModel> _pendingTenancies = const [];
  List<NotificationModel> _notifications = const [];

  @override
  void initState() {
    super.initState();
    _loadOps();
  }

  @override
  void dispose() {
    _aiCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadOps() async {
    final api = ref.read(apiClientProvider);
    try {
      final tRes = await api.get('/tenancies', query: {'status': 'PENDING_APPROVAL'});
      final nRes = await api.get('/notifications');
      if (mounted) {
        setState(() {
          _pendingTenancies = ((tRes['tenancies'] as List<dynamic>?) ?? const [])
              .map((e) => TenancyModel.fromJson(e as Map<String, dynamic>))
              .toList();
          _notifications = ((nRes['notifications'] as List<dynamic>?) ?? const [])
              .map((e) => NotificationModel.fromJson(e as Map<String, dynamic>))
              .toList();
        });
      }
    } catch (_) {
      // Errors surfaced interactively on action retries.
    }
  }

  Future<void> _askAi() async {
    final q = _aiCtrl.text.trim();
    if (q.isEmpty) return;
    setState(() => _aiBusy = true);
    try {
      final res = await ref.read(apiClientProvider).post('/ai/query', data: {'query': q});
      final interaction = (res['interaction'] as Map<String, dynamic>?) ?? const {};
      if (mounted) {
        setState(() => _aiResponse = interaction['responseText'] as String?);
        _aiCtrl.clear();
      }
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally {
      if (mounted) setState(() => _aiBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: _loadOps,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              ActionChip(
                avatar: const Icon(Icons.account_balance_outlined, size: 18),
                label: const Text('Rent Collection Setup'),
                onPressed: () => context.push('/owner/rent-collection'),
              ),
              ActionChip(
                avatar: const Icon(Icons.receipt_outlined, size: 18),
                label: const Text('Expenses'),
                onPressed: () => context.push('/owner/expenses'),
              ),
              ActionChip(
                avatar: const Icon(Icons.shield_outlined, size: 18),
                label: const Text('Security Deposits'),
                onPressed: () => context.push('/deposits'),
              ),
              ActionChip(
                avatar: const Icon(Icons.build_outlined, size: 18),
                label: const Text('Maintenance'),
                onPressed: () => context.push('/maintenance'),
              ),
              ActionChip(
                avatar: const Icon(Icons.chat_bubble_outline, size: 18),
                label: const Text('Messages'),
                onPressed: () => context.push('/messages'),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Aashrya AI Portfolio Assistant',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Queries only your Owner portfolio data through permission-scoped backend tools.',
                    style: TextStyle(color: AppColors.slate, fontSize: 12),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _aiCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Ask about rent collected, pending payments, or vacant units',
                    ),
                  ),
                  const SizedBox(height: 10),
                  FilledButton(
                    onPressed: _aiBusy ? null : _askAi,
                    child: Text(_aiBusy ? 'Analyzing…' : 'Ask AI Assistant'),
                  ),
                  if (_aiResponse != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: AppColors.tealSoft,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(_aiResponse!, style: const TextStyle(color: AppColors.navy)),
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          const Text(
            'Pending Tenant Joining Requests',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          if (_pendingTenancies.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Text('No pending Tenant requests.'),
              ),
            )
          else
            ..._pendingTenancies.map(
              (t) => Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(t.tenantName ?? t.id, style: const TextStyle(fontWeight: FontWeight.w700)),
                      Text('${t.propertyName ?? ''} · Unit ${t.unitNumber ?? ''}'),
                      Text('Rent ${formatInrFromPaise(t.monthlyRentPaise)} · Joining ${formatDateShort(t.joiningDate)}'),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: FilledButton(
                              onPressed: () async {
                                await ref.read(apiClientProvider).post('/tenancies/${t.id}/approve');
                                _loadOps();
                              },
                              child: const Text('Approve'),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: OutlinedButton(
                              onPressed: () async {
                                await ref
                                    .read(apiClientProvider)
                                    .post('/tenancies/${t.id}/reject', data: {'reason': 'Rejected by Owner'});
                                _loadOps();
                              },
                              child: const Text('Reject'),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
          const SizedBox(height: 16),
          const Text(
            'Recent Notifications',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          if (_notifications.isEmpty)
            const EmptyStateCard(
              title: 'All caught up',
              description: 'Rent reminders and payment submission notifications appear here.',
            )
          else
            ..._notifications.take(8).map(
                  (n) => Card(
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      title: Text(n.title, style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text(n.body),
                    ),
                  ),
                ),
        ],
      ),
    );
  }
}
