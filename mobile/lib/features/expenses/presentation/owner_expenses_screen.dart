import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/formatters.dart';
import '../../../shared/models/domain_models.dart';
import '../../../shared/widgets/app_widgets.dart';
import '../../../theme/app_theme.dart';
import '../../owner_dashboard/presentation/owner_home_shell.dart';

final ownerExpensesProvider = FutureProvider.autoDispose<({int totalPaise, List<ExpenseModel> items})>((ref) async {
  final res = await ref.read(apiClientProvider).get('/expenses');
  final raw = (res['items'] as List<dynamic>?) ?? const [];
  return (
    totalPaise: (res['totalAmountPaise'] as num?)?.toInt() ?? 0,
    items: raw.map((e) => ExpenseModel.fromJson(e as Map<String, dynamic>)).toList(),
  );
});

final expenseCategoriesProvider = FutureProvider.autoDispose<List<ExpenseCategoryModel>>((ref) async {
  final res = await ref.read(apiClientProvider).get('/expenses/categories');
  final raw = (res['categories'] as List<dynamic>?) ?? const [];
  return raw.map((e) => ExpenseCategoryModel.fromJson(e as Map<String, dynamic>)).toList();
});

class OwnerExpensesScreen extends ConsumerStatefulWidget {
  const OwnerExpensesScreen({super.key});

  @override
  ConsumerState<OwnerExpensesScreen> createState() => _OwnerExpensesScreenState();
}

class _OwnerExpensesScreenState extends ConsumerState<OwnerExpensesScreen> {
  Future<void> _openCreateExpenseSheet() async {
    final properties = await ref.read(ownerPropertiesProvider.future);
    final categories = await ref.read(expenseCategoriesProvider.future);
    if (!mounted) return;

    String? selectedPropId = properties.isNotEmpty ? properties.first.id : null;
    String? selectedCatId = categories.isNotEmpty ? categories.first.id : null;
    String paymentMethod = 'UPI';
    final amtCtrl = TextEditingController();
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
                const Text('Record Property Expense', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 14),
                DropdownButtonFormField<String>(
                  value: selectedPropId,
                  decoration: const InputDecoration(labelText: 'Property (Optional)'),
                  items: properties
                      .map((p) => DropdownMenuItem(value: p.id, child: Text(p.name)))
                      .toList(),
                  onChanged: (v) => setSheetState(() => selectedPropId = v),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: selectedCatId,
                  decoration: const InputDecoration(labelText: 'Category'),
                  items: categories
                      .map((c) => DropdownMenuItem(value: c.id, child: Text(c.name)))
                      .toList(),
                  onChanged: (v) => setSheetState(() => selectedCatId = v),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: amtCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'Amount (₹)'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: paymentMethod,
                  decoration: const InputDecoration(labelText: 'Payment Method'),
                  items: const [
                    DropdownMenuItem(value: 'UPI', child: Text('UPI')),
                    DropdownMenuItem(value: 'BANK_TRANSFER', child: Text('Bank Transfer')),
                    DropdownMenuItem(value: 'CASH', child: Text('Cash')),
                    DropdownMenuItem(value: 'CARD', child: Text('Card')),
                  ],
                  onChanged: (v) => setSheetState(() => paymentMethod = v ?? 'UPI'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: descCtrl,
                  decoration: const InputDecoration(labelText: 'Description'),
                ),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () async {
                    final rupees = num.tryParse(amtCtrl.text.trim()) ?? 0;
                    if (selectedCatId == null || rupees <= 0 || descCtrl.text.trim().length < 2) {
                      ScaffoldMessenger.of(ctx).showSnackBar(
                        const SnackBar(content: Text('Select category, valid amount, and description.')),
                      );
                      return;
                    }
                    try {
                      await ref.read(apiClientProvider).post('/expenses', data: {
                        if (selectedPropId != null) 'propertyId': selectedPropId,
                        'categoryId': selectedCatId,
                        'amountPaise': (rupees * 100).round(),
                        'expenseDate': DateTime.now().toIso8601String().substring(0, 10),
                        'paymentMethod': paymentMethod,
                        'description': descCtrl.text.trim(),
                      });
                      if (ctx.mounted) Navigator.pop(ctx, true);
                    } on ApiException catch (e) {
                      if (ctx.mounted) {
                        ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.message)));
                      }
                    }
                  },
                  child: const Text('Save Expense'),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    if (created == true) {
      ref.invalidate(ownerExpensesProvider);
    }
  }

  @override
  Widget build(BuildContext context) {
    final asyncExp = ref.watch(ownerExpensesProvider);
    final isOffline = ref.watch(isOfflineProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Property Expenses')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openCreateExpenseSheet,
        icon: const Icon(Icons.add),
        label: const Text('Add Expense'),
      ),
      body: Column(
        children: [
          if (isOffline)
            OfflineBanner(onRetry: () => ref.invalidate(ownerExpensesProvider)),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () => ref.refresh(ownerExpensesProvider.future),
              child: asyncExp.when(
                loading: () => const LoadingStateView(label: 'Loading expenses…'),
                error: (err, _) => ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    ErrorStateCard(
                      error: err,
                      onRetry: () => ref.invalidate(ownerExpensesProvider),
                    ),
                  ],
                ),
                data: (data) => ListView(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
                  children: [
                    KpiCard(
                      label: 'Total Recorded Expenses',
                      value: formatInrFromPaise(data.totalPaise),
                      subtitle: '${data.items.length} entry(s)',
                    ),
                    const SizedBox(height: 16),
                    if (data.items.isEmpty)
                      const EmptyStateCard(
                        title: 'No expenses recorded',
                        description: 'Record repairs, taxes, cleaning, or utilities for any property.',
                      )
                    else
                      ...data.items.map(
                        (e) => Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          child: ListTile(
                            title: Text(e.description, style: const TextStyle(fontWeight: FontWeight.w600)),
                            subtitle: Text(
                              '${e.propertyName ?? 'Portfolio'} · ${e.categoryName ?? e.paymentMethod} · ${formatDateShort(e.expenseDate)}',
                            ),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  formatInrFromPaise(e.amountPaise),
                                  style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.navy),
                                ),
                                IconButton(
                                  tooltip: 'Delete expense',
                                  icon: const Icon(Icons.delete_outline, color: AppColors.danger),
                                  onPressed: () async {
                                    await ref.read(apiClientProvider).delete('/expenses/${e.id}');
                                    ref.invalidate(ownerExpensesProvider);
                                  },
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
