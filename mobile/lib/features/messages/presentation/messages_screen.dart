import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/formatters.dart';
import '../../../shared/models/domain_models.dart';
import '../../../shared/widgets/app_widgets.dart';
import '../../../theme/app_theme.dart';
import '../../tenant_portal/presentation/tenant_home_shell.dart';

final conversationsListProvider = FutureProvider.autoDispose<List<ConversationModel>>((ref) async {
  final res = await ref.read(apiClientProvider).get('/messages/conversations');
  final raw = (res['conversations'] as List<dynamic>?) ?? const [];
  return raw.map((e) => ConversationModel.fromJson(e as Map<String, dynamic>)).toList();
});

class MessagesScreen extends ConsumerStatefulWidget {
  const MessagesScreen({super.key});

  @override
  ConsumerState<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends ConsumerState<MessagesScreen> {
  Future<void> _startConversationSheet() async {
    final user = ref.read(authNotifierProvider).user;
    List<TenancyModel> tenancies = const [];
    if (user?.role == UserRole.tenant) {
      tenancies = await ref.read(tenantTenanciesProvider.future);
    } else {
      final res = await ref.read(apiClientProvider).get('/tenancies');
      tenancies = ((res['items'] as List<dynamic>?) ?? (res['tenancies'] as List<dynamic>?) ?? const [])
          .map((e) => TenancyModel.fromJson(e as Map<String, dynamic>))
          .toList();
    }
    if (!mounted) return;
    if (tenancies.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('No tenancy found to message.')),
      );
      return;
    }

    String tenancyId = tenancies.first.id;
    final subCtrl = TextEditingController(text: 'Tenancy Support');
    final created = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Start Conversation', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: tenancyId,
              decoration: const InputDecoration(labelText: 'Tenancy'),
              items: tenancies
                  .map((t) => DropdownMenuItem(
                        value: t.id,
                        child: Text('${t.propertyName ?? 'Property'} · ${t.unitNumber ?? t.tenantName ?? ''}'),
                      ))
                  .toList(),
              onChanged: (v) => tenancyId = v ?? tenancyId,
            ),
            const SizedBox(height: 10),
            TextField(controller: subCtrl, decoration: const InputDecoration(labelText: 'Subject')),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: () async {
                final res = await ref.read(apiClientProvider).post('/messages/conversations', data: {
                  'tenancyId': tenancyId,
                  'subject': subCtrl.text.trim(),
                });
                final conv = (res['conversation'] as Map<String, dynamic>?) ?? const {};
                if (ctx.mounted) Navigator.pop(ctx, conv['id'] as String?);
              },
              child: const Text('Open Thread'),
            ),
          ],
        ),
      ),
    );

    if (created != null && mounted) {
      ref.invalidate(conversationsListProvider);
      await Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => ConversationThreadScreen(conversationId: created)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final asyncConvs = ref.watch(conversationsListProvider);
    final isOffline = ref.watch(isOfflineProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Owner–Tenant Messages')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _startConversationSheet,
        icon: const Icon(Icons.chat_bubble_outline_rounded),
        label: const Text('New Thread'),
      ),
      body: Column(
        children: [
          if (isOffline) OfflineBanner(onRetry: () => ref.invalidate(conversationsListProvider)),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () => ref.refresh(conversationsListProvider.future),
              child: asyncConvs.when(
                loading: () => const LoadingStateView(label: 'Loading conversations…'),
                error: (err, _) => ListView(
                  padding: const EdgeInsets.all(16),
                  children: [ErrorStateCard(error: err, onRetry: () => ref.invalidate(conversationsListProvider))],
                ),
                data: (convs) {
                  if (convs.isEmpty) {
                    return ListView(
                      padding: const EdgeInsets.all(16),
                      children: const [
                        EmptyStateCard(
                          title: 'No conversations yet',
                          description: 'Start a scoped tenancy thread to discuss bills, rent, or maintenance.',
                        ),
                      ],
                    );
                  }
                  return ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
                    itemCount: convs.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (_, idx) {
                      final c = convs[idx];
                      return Card(
                        child: ListTile(
                          title: Text(c.subject, style: const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Text(
                            '${c.tenantName ?? c.ownerName ?? 'Tenancy Thread'} · ${formatDateShort(c.lastMessageAt)}',
                          ),
                          trailing: c.unreadCount > 0 ? StatusBadge(status: '${c.unreadCount} NEW') : null,
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => ConversationThreadScreen(conversationId: c.id),
                            ),
                          ),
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

class ConversationThreadScreen extends ConsumerStatefulWidget {
  const ConversationThreadScreen({required this.conversationId, super.key});

  final String conversationId;

  @override
  ConsumerState<ConversationThreadScreen> createState() => _ConversationThreadScreenState();
}

class _ConversationThreadScreenState extends ConsumerState<ConversationThreadScreen> {
  final _msgCtrl = TextEditingController();
  List<MessageModel> _messages = const [];
  String _subject = 'Conversation';
  bool _loading = true;
  bool _sending = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref.read(apiClientProvider).get('/messages/conversations/${widget.conversationId}');
      final conv = (res['conversation'] as Map<String, dynamic>?) ?? const {};
      final raw = (res['messages'] as List<dynamic>?) ?? const [];
      if (mounted) {
        setState(() {
          _subject = (conv['subject'] as String?) ?? 'Conversation';
          _messages = raw.map((e) => MessageModel.fromJson(e as Map<String, dynamic>)).toList();
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = e);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    final text = _msgCtrl.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      await ref.read(apiClientProvider).post(
        '/messages/conversations/${widget.conversationId}/messages',
        data: {'body': text},
      );
      _msgCtrl.clear();
      await _load();
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final myRole = ref.watch(authNotifierProvider).user?.role == UserRole.owner ? 'OWNER' : 'TENANT';

    return Scaffold(
      appBar: AppBar(title: Text(_subject)),
      body: SafeArea(
        child: _loading
            ? const LoadingStateView(label: 'Loading messages…')
            : _error != null
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: ErrorStateCard(error: _error!, onRetry: _load),
                  )
                : Column(
                    children: [
                      Expanded(
                        child: ListView.builder(
                          padding: const EdgeInsets.all(16),
                          itemCount: _messages.length,
                          itemBuilder: (_, idx) {
                            final m = _messages[idx];
                            final isMine = m.senderRole.toUpperCase() == myRole;
                            return Align(
                              alignment: isMine ? Alignment.centerRight : Alignment.centerLeft,
                              child: Container(
                                margin: const EdgeInsets.only(bottom: 10),
                                padding: const EdgeInsets.all(12),
                                constraints: const BoxConstraints(maxWidth: 300),
                                decoration: BoxDecoration(
                                  color: isMine ? AppColors.tealSoft : AppColors.surface,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: AppColors.border),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      m.senderRole,
                                      style: const TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w700,
                                        color: AppColors.slate,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(m.body, style: const TextStyle(color: AppColors.navy)),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: const BoxDecoration(
                          color: AppColors.surface,
                          border: Border(top: BorderSide(color: AppColors.border)),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: TextField(
                                controller: _msgCtrl,
                                decoration: const InputDecoration(hintText: 'Type message…'),
                              ),
                            ),
                            const SizedBox(width: 8),
                            FilledButton(
                              onPressed: _sending ? null : _send,
                              child: const Icon(Icons.send_rounded),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
      ),
    );
  }
}
