import 'package:flutter/material.dart';
import '../../core/network/api_client.dart';
import '../../theme/app_theme.dart';

class StatusBadge extends StatelessWidget {
  const StatusBadge({
    required this.status,
    super.key,
  });

  final String status;

  @override
  Widget build(BuildContext context) {
    final upper = status.toUpperCase();
    Color fg = AppColors.slate;
    Color bg = const Color(0xFFF1F5F9);

    if (const {
      'ACTIVE',
      'PAID',
      'APPROVED',
      'VERIFIED',
      'RESOLVED',
      'CONFIRMED',
      'SETTLED',
      'HELD',
    }.contains(upper)) {
      fg = AppColors.success;
      bg = const Color(0xFFF0FDF4);
    } else if (const {
      'PARTIALLY_PAID',
      'PENDING',
      'PENDING_APPROVAL',
      'PENDING_VERIFICATION',
      'IN_PROGRESS',
      'DRAFT',
      'UNDER_REVIEW',
    }.contains(upper)) {
      fg = AppColors.warning;
      bg = const Color(0xFFFFFBEB);
    } else if (const {
      'OVERDUE',
      'EXPIRED',
      'FAILED',
      'REJECTED',
      'SUSPENDED',
      'CANCELLED',
      'SENSITIVE',
    }.contains(upper)) {
      fg = AppColors.danger;
      bg = const Color(0xFFFEF2F2);
    } else if (const {'OCCUPIED', 'RESIDENTIAL', 'COMMERCIAL', 'WAREHOUSE', 'LIABILITY'}.contains(upper)) {
      fg = AppColors.teal;
      bg = AppColors.tealSoft;
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        upper.replaceAll('_', ' '),
        style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class OfflineBanner extends StatelessWidget {
  const OfflineBanner({required this.onRetry, super.key});

  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return MaterialBanner(
      backgroundColor: const Color(0xFFFFFBEB),
      content: const Text(
        'Offline or backend unreachable. Financial actions and payments remain disabled until connected.',
        style: TextStyle(color: AppColors.navy, fontSize: 12),
      ),
      leading: const Icon(Icons.wifi_off_rounded, color: AppColors.warning),
      actions: [
        TextButton(onPressed: onRetry, child: const Text('Retry')),
      ],
    );
  }
}

class KpiCard extends StatelessWidget {
  const KpiCard({
    required this.label,
    required this.value,
    this.subtitle,
    this.valueColor,
    super.key,
  });

  final String label;
  final String value;
  final String? subtitle;
  final Color? valueColor;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: const TextStyle(
                color: AppColors.slate,
                fontSize: 12,
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              value,
              style: TextStyle(
                color: valueColor ?? AppColors.navy,
                fontSize: 20,
                fontWeight: FontWeight.w700,
              ),
            ),
            if (subtitle != null) ...[
              const SizedBox(height: 4),
              Text(
                subtitle!,
                style: const TextStyle(color: AppColors.slate, fontSize: 12),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class EmptyStateCard extends StatelessWidget {
  const EmptyStateCard({
    required this.title,
    required this.description,
    this.action,
    super.key,
  });

  final String title;
  final String description;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              title,
              textAlign: TextAlign.center,
              style: const TextStyle(
                color: AppColors.navy,
                fontSize: 16,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              description,
              textAlign: TextAlign.center,
              style: const TextStyle(color: AppColors.slate, fontSize: 14),
            ),
            if (action != null) ...[
              const SizedBox(height: 16),
              action!,
            ],
          ],
        ),
      ),
    );
  }
}

class ErrorStateCard extends StatelessWidget {
  const ErrorStateCard({
    required this.error,
    required this.onRetry,
    super.key,
  });

  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final isOffline = error is ApiException && (error as ApiException).isOffline;
    final msg = error is ApiException ? (error as ApiException).message : error.toString();

    return EmptyStateCard(
      title: isOffline ? 'Backend Unavailable (Offline)' : 'Something went wrong',
      description: msg,
      action: FilledButton.icon(
        onPressed: onRetry,
        icon: const Icon(Icons.refresh_rounded),
        label: const Text('Retry'),
      ),
    );
  }
}

class LoadingStateView extends StatelessWidget {
  const LoadingStateView({this.label = 'Loading…', super.key});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const CircularProgressIndicator(),
          const SizedBox(height: 12),
          Text(label, style: const TextStyle(color: AppColors.slate, fontSize: 13)),
        ],
      ),
    );
  }
}
