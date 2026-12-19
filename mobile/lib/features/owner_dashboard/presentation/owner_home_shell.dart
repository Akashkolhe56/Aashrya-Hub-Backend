import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/formatters.dart';
import '../../../shared/models/domain_models.dart';
import '../../../shared/widgets/app_widgets.dart';
import '../../../theme/app_theme.dart';
import 'owner_operations_sheets.dart';

final ownerOverviewProvider = FutureProvider.autoDispose<PortfolioOverview>((ref) async {
  final res = await ref.read(apiClientProvider).get('/properties/portfolio/overview');
  return PortfolioOverview.fromJson(res);
});

final ownerPropertiesProvider = FutureProvider.autoDispose<List<PropertyModel>>((ref) async {
  final res = await ref.read(apiClientProvider).get('/properties');
  final raw = (res['items'] as List<dynamic>?) ?? (res['properties'] as List<dynamic>?) ?? const [];
  return raw.map((e) => PropertyModel.fromJson(e as Map<String, dynamic>)).toList();
});

final ownerBillsProvider = FutureProvider.autoDispose<List<BillModel>>((ref) async {
  final res = await ref.read(apiClientProvider).get('/bills');
  final raw = (res['items'] as List<dynamic>?) ?? (res['bills'] as List<dynamic>?) ?? const [];
  return raw.map((e) => BillModel.fromJson(e as Map<String, dynamic>)).toList();
});

class OwnerHomeShell extends ConsumerStatefulWidget {
  const OwnerHomeShell({super.key});

  @override
  ConsumerState<OwnerHomeShell> createState() => _OwnerHomeShellState();
}

class _OwnerHomeShellState extends ConsumerState<OwnerHomeShell> {
  int _tabIndex = 0;

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authNotifierProvider).user;
    final isOffline = ref.watch(isOfflineProvider);

    final pages = [
      const _OwnerOverviewTab(),
      const _OwnerPropertiesTab(),
      const _OwnerBillingTab(),
      const OwnerOperationsTab(),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Text(
          _tabIndex == 0
              ? 'Portfolio Overview'
              : _tabIndex == 1
                  ? 'Properties'
                  : _tabIndex == 2
                      ? 'Billing'
                      : 'Operations & AI',
        ),
        actions: [
          if (user != null)
            Padding(
              padding: const EdgeInsets.only(right: 4),
              child: Center(
                child: Text(
                  user.fullName.split(' ').first,
                  style: const TextStyle(color: AppColors.slate, fontSize: 13),
                ),
              ),
            ),
          IconButton(
            tooltip: 'Sign Out',
            icon: const Icon(Icons.logout_rounded),
            onPressed: () => ref.read(authNotifierProvider.notifier).logout(),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            if (isOffline)
              OfflineBanner(
                onRetry: () {
                  ref.invalidate(ownerOverviewProvider);
                  ref.invalidate(ownerPropertiesProvider);
                  ref.invalidate(ownerBillsProvider);
                },
              ),
            Expanded(child: pages[_tabIndex]),
          ],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(Icons.dashboard_rounded),
            label: 'Overview',
          ),
          NavigationDestination(
            icon: Icon(Icons.apartment_outlined),
            selectedIcon: Icon(Icons.apartment_rounded),
            label: 'Properties',
          ),
          NavigationDestination(
            icon: Icon(Icons.receipt_long_outlined),
            selectedIcon: Icon(Icons.receipt_long_rounded),
            label: 'Billing',
          ),
          NavigationDestination(
            icon: Icon(Icons.auto_awesome_outlined),
            selectedIcon: Icon(Icons.auto_awesome_rounded),
            label: 'Ops & AI',
          ),
        ],
      ),
    );
  }
}

class _OwnerOverviewTab extends ConsumerWidget {
  const _OwnerOverviewTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncData = ref.watch(ownerOverviewProvider);

    return RefreshIndicator(
      onRefresh: () => ref.refresh(ownerOverviewProvider.future),
      child: asyncData.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            EmptyStateCard(
              title: 'Unable to load overview',
              description: err.toString(),
              action: FilledButton(
                onPressed: () => ref.invalidate(ownerOverviewProvider),
                child: const Text('Retry'),
              ),
            ),
          ],
        ),
        data: (data) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            GridView.count(
              crossAxisCount: 2,
              mainAxisSpacing: 12,
              crossAxisSpacing: 12,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              childAspectRatio: 1.35,
              children: [
                KpiCard(
                  label: 'Properties',
                  value: '${data.totalProperties}',
                  subtitle: '${data.occupiedUnits}/${data.totalUnits} units occupied',
                ),
                KpiCard(
                  label: 'Active Tenants',
                  value: '${data.activeTenants}',
                  subtitle: '${data.vacantUnits} vacant',
                ),
                KpiCard(
                  label: 'Collected',
                  value: formatInrFromPaise(data.totalCollectedPaise),
                  valueColor: AppColors.success,
                  subtitle: 'Billed ${formatInrFromPaise(data.totalBilledPaise)}',
                ),
                KpiCard(
                  label: 'Outstanding',
                  value: formatInrFromPaise(data.totalOutstandingPaise),
                  valueColor: AppColors.warning,
                  subtitle: '${formatInrFromPaise(data.overdueAmountPaise)} overdue',
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _OwnerPropertiesTab extends ConsumerStatefulWidget {
  const _OwnerPropertiesTab();

  @override
  ConsumerState<_OwnerPropertiesTab> createState() => _OwnerPropertiesTabState();
}

class _OwnerPropertiesTabState extends ConsumerState<_OwnerPropertiesTab> {
  String _filter = 'ALL';

  Future<void> _showCreatePropertySheet() async {
    final nameCtrl = TextEditingController();
    final addrCtrl = TextEditingController();
    final cityCtrl = TextEditingController(text: 'Bengaluru');
    String cat = 'RESIDENTIAL';

    final created = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) => Padding(
          padding: EdgeInsets.fromLTRB(
            20,
            20,
            20,
            MediaQuery.of(ctx).viewInsets.bottom + 20,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Add Property',
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 14),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'RESIDENTIAL', label: Text('Res')),
                  ButtonSegment(value: 'COMMERCIAL', label: Text('Com')),
                  ButtonSegment(value: 'WAREHOUSE', label: Text('Wh')),
                ],
                selected: {cat},
                onSelectionChanged: (s) => setSheetState(() => cat = s.first),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: nameCtrl,
                decoration: const InputDecoration(labelText: 'Property Name'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: addrCtrl,
                decoration: const InputDecoration(labelText: 'Street Address'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: cityCtrl,
                decoration: const InputDecoration(labelText: 'City'),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () async {
                  try {
                    final propType = cat == 'COMMERCIAL'
                        ? 'RETAIL_SHOP'
                        : cat == 'WAREHOUSE'
                            ? 'GODOWN'
                            : 'APARTMENT';
                    await ref.read(apiClientProvider).post('/properties', data: {
                      'name': nameCtrl.text.trim(),
                      'category': cat,
                      'propertySubtype': propType,
                      'addressLine1': addrCtrl.text.trim(),
                      'city': cityCtrl.text.trim(),
                      'state': 'Karnataka',
                      'postalCode': '560001',
                      'country': 'IN',
                    });
                    if (ctx.mounted) Navigator.pop(ctx, true);
                  } on ApiException catch (e) {
                    if (ctx.mounted) {
                      ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.message)));
                    }
                  }
                },
                child: const Text('Save Property'),
              ),
            ],
          ),
        ),
      ),
    );

    if (created == true) {
      ref.invalidate(ownerPropertiesProvider);
      ref.invalidate(ownerOverviewProvider);
    }
  }

  @override
  Widget build(BuildContext context) {
    final asyncProps = ref.watch(ownerPropertiesProvider);

    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: AppColors.teal,
        foregroundColor: Colors.white,
        onPressed: _showCreatePropertySheet,
        icon: const Icon(Icons.add),
        label: const Text('Add Property'),
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
            child: Row(
              children: ['ALL', 'RESIDENTIAL', 'COMMERCIAL', 'WAREHOUSE'].map((c) {
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(c),
                    selected: _filter == c,
                    onSelected: (_) => setState(() => _filter = c),
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () => ref.refresh(ownerPropertiesProvider.future),
              child: asyncProps.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (e, _) => Center(child: Text(e.toString())),
                data: (items) {
                  final list = _filter == 'ALL'
                      ? items
                      : items.where((p) => p.category == _filter).toList();
                  if (list.isEmpty) {
                    return ListView(
                      padding: const EdgeInsets.all(16),
                      children: const [
                        EmptyStateCard(
                          title: 'No properties yet',
                          description: 'Tap Add Property to create residential, commercial, or warehouse assets.',
                        ),
                      ],
                    );
                  }
                  return ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 90),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (_, idx) {
                      final p = list[idx];
                      return Card(
                        child: ListTile(
                          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                          title: Text(p.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Text('${p.addressLine1}, ${p.city}'),
                          trailing: StatusBadge(status: p.category),
                          onTap: () => context.push('/owner/properties/${p.id}'),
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

class _OwnerBillingTab extends ConsumerWidget {
  const _OwnerBillingTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncBills = ref.watch(ownerBillsProvider);

    return RefreshIndicator(
      onRefresh: () => ref.refresh(ownerBillsProvider.future),
      child: asyncBills.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text(e.toString())),
        data: (bills) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            FilledButton.icon(
              onPressed: () async {
                final now = DateTime.now();
                try {
                  final res = await ref.read(apiClientProvider).post('/bills/bulk-generate', data: {
                    'billingYear': now.year,
                    'billingMonth': now.month,
                    'includeMaintenance': true,
                    'publishImmediately': false,
                  });
                  ref.invalidate(ownerBillsProvider);
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text('Generated ${res['generatedCount'] ?? 0} draft bills')),
                    );
                  }
                } on ApiException catch (e) {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
                  }
                }
              },
              icon: const Icon(Icons.bolt),
              label: const Text('Bulk Generate Due Bills'),
            ),
            const SizedBox(height: 14),
            if (bills.isEmpty)
              const EmptyStateCard(
                title: 'No bills created yet',
                description: 'Create or bulk-generate bills for your active tenancies.',
              )
            else
              ...bills.map(
                (b) => Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Card(
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(b.billNumber, style: const TextStyle(fontWeight: FontWeight.w700)),
                              StatusBadge(status: b.status),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text('${b.tenantName ?? ''} · Due ${formatDateShort(b.dueDate)}'),
                          const SizedBox(height: 6),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text('Total: ${formatInrFromPaise(b.totalAmountPaise)}'),
                              Text(
                                'Due: ${formatInrFromPaise(b.outstandingAmountPaise)}',
                                style: const TextStyle(fontWeight: FontWeight.w700),
                              ),
                            ],
                          ),
                          if (b.status == 'DRAFT') ...[
                            const SizedBox(height: 10),
                            OutlinedButton(
                              onPressed: () async {
                                await ref.read(apiClientProvider).post('/bills/${b.id}/approve-publish');
                                ref.invalidate(ownerBillsProvider);
                              },
                              child: const Text('Approve & Publish Bill'),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
