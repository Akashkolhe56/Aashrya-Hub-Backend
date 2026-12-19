import 'package:intl/intl.dart';

final _inrFormatter = NumberFormat.currency(
  locale: 'en_IN',
  symbol: '₹',
  decimalDigits: 0,
);

final _inrDecimalFormatter = NumberFormat.currency(
  locale: 'en_IN',
  symbol: '₹',
  decimalDigits: 2,
);

String formatInrFromPaise(int? paise) {
  final safePaise = paise ?? 0;
  final rupees = safePaise / 100.0;
  if (safePaise % 100 == 0) {
    return _inrFormatter.format(rupees);
  }
  return _inrDecimalFormatter.format(rupees);
}

String formatDateShort(String? iso) {
  if (iso == null || iso.isEmpty) return '—';
  final parsed = DateTime.tryParse(iso);
  if (parsed == null) return iso;
  return DateFormat('dd MMM yyyy').format(parsed.toLocal());
}
