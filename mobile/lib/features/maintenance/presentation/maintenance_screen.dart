import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/formatters.dart';
import '../../../shared/models/domain_models.dart';
import '../../../shared/widgets/app_widgets.dart';
import '../../../theme/app_theme.dart';
import '../../tenant_portal/presentation/tenant_home_shell.dart';

final maintenanceListProvider = FutureProvider.autoDispose<List<MaintenanceModel>>((ref) async {
  final res = await ref.read(apiClientProvider).get('/maintenance');
  final raw = (res['items'] as List<dynamic>?) ?? (res['requests'] as List<dynamic>?) ?? const [];
  return raw.map((e) => MaintenanceModel.fromJson(e as Map<String, dynamic>)).toList();
});

class MaintenanceScreen extends ConsumerStatefulWidget {
  const MaintenanceScreen({super.key});

  @override
  ConsumerState<MaintenanceScreen> createState() => _MaintenanceScreenState();
}

class _MaintenanceScreenState extends ConsumerState<MaintenanceScreen> {
  Future<void> _openCreateTicketSheet() async {
    final tenancies = await ref.read(tenantTenanciesProvider.future);
    final active = tenancies.where((t) => t.status == 'ACTIVE').toList();
    if (!mounted) return;
    if (active.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('An active tenancy is required to submit maintenance tickets.')),
      );
      return;
    }

    String tenancyId = active.first.id;
    String category = 'PLUMBING';
    String priority = 'MEDIUM';
    final titleCtrl = TextEditingController();
    final descCtrl = TextEditingController();

    final created = await showModalBottomSheet<bool>(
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
                const Text('Submit Maintenance Ticket', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  value: tenancyId,
                  decoration: const InputDecoration(labelText: 'Property / Unit'),
                  items: active
                      .map((t) => DropdownMenuItem(
                            value: t.id,
                            child: Text('${t.propertyName ?? 'Property'} · ${t.unitNumber ?? ''}'),
                          ))
                      .toList(),
                  onChanged: (v) => setSheetState(() => tenancyId = v ?? tenancyId),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: category,
                  decoration: const InputDecoration(labelText: 'Category'),
                  items: const [
                    DropdownMenuItem(value: 'PLUMBING', child: Text('Plumbing')),
                    DropdownMenuItem(value: 'ELECTRICAL', child: Text('Electrical')),
                    DropdownMenuItem(value: 'STRUCTURAL', child: Text('Structural / Shutter')),
                    DropdownMenuItem(value: 'CLEANING', child: Text('Cleaning')),
                    DropdownMenuItem(value: 'OTHER', child: Text('Other')),
                  ],
                  onChanged: (v) => setSheetState(() => category = v ?? 'PLUMBING'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: priority,
                  decoration: const InputDecoration(labelText: 'Priority'),
                  items: const [
                    DropdownMenuItem(value: 'LOW', child: Text('Low')),
                    DropdownMenuItem(value: 'MEDIUM', child: Text('Medium')),
                    DropdownMenuItem(value: 'HIGH', child: Text('High')),
                    DropdownMenuItem(value: 'URGENT', child: Text('Urgent')),
                  ],
                  onChanged: (v) => setSheetState(() => priority = v ?? 'MEDIUM'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: titleCtrl,
                  decoration: const InputDecoration(labelText: 'Summary Title'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: descCtrl,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: 'Detailed Description'),
                ),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () async {
                    if (titleCtrl.text.trim().length < 3 || descCtrl.text.trim().length < 5) {
                      ScaffoldMessenger.of(ctx).showSnackBar(
                        const SnackBar(content: Text('Enter a clear title and description.')),
                      );
                      return;
                    }
                    try {
                      await ref.read(apiClientProvider).post('/maintenance', data: {
                        'tenancyId': tenancyId,
                        'category': category,
                        'priority': priority,
                        'title': titleCtrl.text.trim(),
                        'description': descCtrl.text.trim(),
                      });
                      if (ctx.mounted) Navigator.pop(ctx, true);
                    } on ApiException catch (e) {
                      if (ctx.mounted) {
                        ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.message)));
                      }
                    }
                  },
                  child: const Text('Submit Ticket'),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    if (created == true) {
      ref.invalidate(maintenanceListProvider);
    }
  }

  Future<void> _openTicketDetailSheet(MaintenanceModel ticket, bool isOwner) async {
    final commentCtrl = TextEditingController();
    MaintenanceModel detail = ticket;
    try {
      final res = await ref.read(apiClientProvider).get('/maintenance/${ticket.id}');
      detail = MaintenanceModel.fromJson((res['request'] as Map<String, dynamic>?) ?? const {});
    } catch (_) {}

    if (!mounted) return;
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
                    Expanded(
                      child: Text(detail.title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                    ),
                    StatusBadge(status: detail.status),
                  ],
                ),
                const SizedBox(height: 6),
                Text(detail.description, style: const TextStyle(color: AppColors.slate)),
                if (isOwner) ...[
                  const SizedBox(height: 14),
                  DropdownButtonFormField<String>(
                    value: detail.status,
                    decoration: const InputDecoration(labelText: 'Update Status'),
                    items: const [
                      DropdownMenuItem(value: 'NEW', child: Text('NEW')),
                      DropdownMenuItem(value: 'PENDING', child: Text('PENDING')),
                      DropdownMenuItem(value: 'IN_PROGRESS', child: Text('IN_PROGRESS')),
                      DropdownMenuItem(value: 'RESOLVED', child: Text('RESOLVED')),
                      DropdownMenuItem(value: 'REJECTED', child: Text('REJECTED')),
                    ],
                    onChanged: (nextStatus) async {
                      if (nextStatus == null) return;
                      final res = await ref.read(apiClientProvider).patch(
                        '/maintenance/${detail.id}',
                        data: {'status': nextStatus},
                      );
                      setSheetState(() {
                        detail = MaintenanceModel.fromJson((res['request'] as Map<String, dynamic>?) ?? const {});
                      });
                      ref.invalidate(maintenanceListProvider);
                    },
                  ),
                ],
                const SizedBox(height: 16),
                const Text('Activity & Comments', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                if (detail.comments.isEmpty)
                  const Text('No comments yet.', style: TextStyle(color: AppColors.slate, fontSize: 13))
                else
                  ...detail.comments.map(
                    (c) => Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.canvas,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text('${c.authorRole}: ${c.message}', style: const TextStyle(fontSize: 13)),
                      ),
                    ),
                  ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: commentCtrl,
                        decoration: const InputDecoration(labelText: 'Add comment'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    FilledButton(
                      onPressed: () async {
                        final msg = commentCtrl.text.trim();
                        if (msg.isEmpty) return;
                        final res = await ref.read(apiClientProvider).post(
                          '/maintenance/${detail.id}/comments',
                          data: {'message': msg},
                        );
                        commentCtrl.clear();
                        setSheetState(() {
                          detail = MaintenanceModel.fromJson((res['request'] as Map<String, dynamic>?) ?? const {});
                        });
                      },
                      child: const Text('Send'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authNotifierProvider).user;
    final isTenant = user?.role == UserRole.tenant;
    final isOwner = user?.role == UserRole.owner;
    final asyncTickets = ref.watch(maintenanceListProvider);
    final isOffline = ref.watch(isOfflineProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Maintenance Tickets')),
      floatingActionButton: isTenant
          ? FloatingActionButton.extended(
              onPressed: _openCreateTicketSheet,
              icon: const Icon(Icons.add),
              label: const Text('New Ticket'),
            )
          : null,
      body: Column(
        children: [
          if (isOffline) OfflineBanner(onRetry: () => ref.invalidate(maintenanceListProvider)),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () => ref.refresh(maintenanceListProvider.future),
              child: asyncTickets.when(
                loading: () => const LoadingStateView(label: 'Loading maintenance tickets…'),
                error: (err, _) => ListView(
                  padding: const EdgeInsets.all(16),
                  children: [ErrorStateCard(error: err, onRetry: () => ref.invalidate(maintenanceListProvider))],
                ),
                data: (items) {
                  if (items.isEmpty) {
                    return ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        EmptyStateCard(
                          title: 'No maintenance tickets',
                          description: isTenant
                              ? 'Tap New Ticket to report an issue in your room, shop, or warehouse.'
                              : 'Tenant repair requests across your properties will appear here.',
                        ),
                      ],
                    );
                  }
                  return ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
                    itemCount: items.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (_, idx) {
                      final r = items[idx];
                      return Card(
                        child: ListTile(
                          title: Text(r.title, style: const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Text(
                            '${r.propertyName ?? ''} ${r.unitCode ?? ''} · ${r.priority} · ${formatDateShort(r.createdAt)}',
                          ),
                          trailing: StatusBadge(status: r.status),
                          onTap: () => _openTicketDetailSheet(r, isOwner),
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
