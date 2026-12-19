import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/formatters.dart';
import '../../../shared/models/domain_models.dart';
import '../../../shared/widgets/app_widgets.dart';

class OwnerPropertyDetailScreen extends ConsumerStatefulWidget {
  const OwnerPropertyDetailScreen({required this.propertyId, super.key});

  final String propertyId;

  @override
  ConsumerState<OwnerPropertyDetailScreen> createState() => _OwnerPropertyDetailScreenState();
}

class _OwnerPropertyDetailScreenState extends ConsumerState<OwnerPropertyDetailScreen> {
  Map<String, dynamic>? _dashboard;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref.read(apiClientProvider).get('/properties/${widget.propertyId}/dashboard');
      if (mounted) setState(() => _dashboard = res);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _addUnitSheet(String category) async {
    final unitCtrl = TextEditingController();
    final rentCtrl = TextEditingController(text: '12000');
    final depCtrl = TextEditingController(text: '24000');

    final added = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Add Room / Unit', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            TextField(controller: unitCtrl, decoration: const InputDecoration(labelText: 'Unit Number')),
            const SizedBox(height: 10),
            TextField(
              controller: rentCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Monthly Rent (₹)'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: depCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Security Deposit (₹)'),
            ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: () async {
                await ref.read(apiClientProvider).post('/units', data: {
                  'propertyId': widget.propertyId,
                  'unitCode': unitCtrl.text.trim(),
                  'monthlyRentPaise': (num.tryParse(rentCtrl.text) ?? 0).round() * 100,
                  'securityDepositPaise': (num.tryParse(depCtrl.text) ?? 0).round() * 100,
                });
                if (ctx.mounted) Navigator.pop(ctx, true);
              },
              child: const Text('Create Unit & Invitation ID'),
            ),
          ],
        ),
      ),
    );
    if (added == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final propJson = (_dashboard?['property'] as Map<String, dynamic>?) ?? const {};
    final property = PropertyModel.fromJson(propJson);
    final rawUnits = (_dashboard?['units'] as List<dynamic>?) ?? const [];
    final units = rawUnits.map((e) => UnitModel.fromJson(e as Map<String, dynamic>)).toList();

    return Scaffold(
      appBar: AppBar(title: Text(property.name.isEmpty ? 'Property Details' : property.name)),
      floatingActionButton: _dashboard != null
          ? FloatingActionButton.extended(
              onPressed: () => _addUnitSheet(property.category),
              icon: const Icon(Icons.add),
              label: const Text('Add Unit'),
            )
          : null,
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!))
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
                    children: [
                      if (units.isEmpty)
                        const EmptyStateCard(
                          title: 'No units added yet',
                          description: 'Add a room, shop, or warehouse unit to invite Tenants.',
                        )
                      else
                        ...units.map(
                          (u) => Padding(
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
                                        Text('Unit ${u.unitNumber}',
                                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                                        StatusBadge(status: u.occupancyStatus),
                                      ],
                                    ),
                                    const SizedBox(height: 6),
                                    Text(
                                      'Rent: ${formatInrFromPaise(u.monthlyRentPaise)} · Deposit: ${formatInrFromPaise(u.securityDepositPaise)}',
                                    ),
                                    const SizedBox(height: 10),
                                    OutlinedButton.icon(
                                      onPressed: () async {
                                        final res = await ref
                                            .read(apiClientProvider)
                                            .post('/invitations/rotate', data: {'unitId': u.id});
                                        final inv = (res['invitation'] as Map<String, dynamic>?) ?? const {};
                                        final code = (inv['invitationCode'] as String?) ?? '';
                                        if (code.isNotEmpty) {
                                          await Clipboard.setData(ClipboardData(text: code));
                                          if (context.mounted) {
                                            ScaffoldMessenger.of(context).showSnackBar(
                                              SnackBar(content: Text('New Invitation ID copied: $code')),
                                            );
                                          }
                                        }
                                      },
                                      icon: const Icon(Icons.key_rounded, size: 18),
                                      label: const Text('Rotate & Copy Invitation ID'),
                                    ),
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
