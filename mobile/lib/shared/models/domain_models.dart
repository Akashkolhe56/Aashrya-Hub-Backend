import 'package:meta/meta.dart';

enum UserRole { owner, tenant, superAdmin, unknown }

UserRole parseUserRole(String? raw) {
  switch ((raw ?? '').toUpperCase()) {
    case 'OWNER':
      return UserRole.owner;
    case 'TENANT':
      return UserRole.tenant;
    case 'SUPER_ADMIN':
      return UserRole.superAdmin;
    default:
      return UserRole.unknown;
  }
}

@immutable
class AuthUser {
  const AuthUser({
    required this.id,
    required this.role,
    required this.fullName,
    this.email,
    this.phone,
    this.status = 'ACTIVE',
  });

  final String id;
  final UserRole role;
  final String fullName;
  final String? email;
  final String? phone;
  final String status;

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    final profile = json['profile'] as Map<String, dynamic>?;
    return AuthUser(
      id: (json['id'] as String?) ?? '',
      role: parseUserRole(json['role'] as String?),
      fullName: ((json['fullName'] ?? profile?['fullName']) as String?) ?? '',
      email: json['email'] as String?,
      phone: json['phone'] as String?,
      status: (json['status'] as String?) ?? 'ACTIVE',
    );
  }

  AuthUser copyWith({String? fullName, String? status}) {
    return AuthUser(
      id: id,
      role: role,
      fullName: fullName ?? this.fullName,
      email: email,
      phone: phone,
      status: status ?? this.status,
    );
  }

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is AuthUser &&
          id == other.id &&
          role == other.role &&
          fullName == other.fullName &&
          email == other.email &&
          phone == other.phone &&
          status == other.status;

  @override
  int get hashCode => Object.hash(id, role, fullName, email, phone, status);
}

@immutable
class PortfolioOverview {
  const PortfolioOverview({
    required this.totalProperties,
    required this.totalUnits,
    required this.occupiedUnits,
    required this.vacantUnits,
    required this.activeTenants,
    required this.totalBilledPaise,
    required this.totalCollectedPaise,
    required this.totalOutstandingPaise,
    required this.overdueAmountPaise,
  });

  final int totalProperties;
  final int totalUnits;
  final int occupiedUnits;
  final int vacantUnits;
  final int activeTenants;
  final int totalBilledPaise;
  final int totalCollectedPaise;
  final int totalOutstandingPaise;
  final int overdueAmountPaise;

  factory PortfolioOverview.fromJson(Map<String, dynamic> json) {
    final fin = (json['financials'] as Map<String, dynamic>?) ?? const {};
    return PortfolioOverview(
      totalProperties: (json['totalProperties'] as num?)?.toInt() ?? 0,
      totalUnits: (json['totalUnits'] as num?)?.toInt() ?? 0,
      occupiedUnits: (json['occupiedUnits'] as num?)?.toInt() ?? 0,
      vacantUnits: (json['vacantUnits'] as num?)?.toInt() ?? 0,
      activeTenants: ((json['activeTenantsCount'] ?? json['activeTenants']) as num?)?.toInt() ?? 0,
      totalBilledPaise: ((json['totalBilledPaise'] ?? fin['totalBilledPaise']) as num?)?.toInt() ?? 0,
      totalCollectedPaise: ((json['totalCollectedPaise'] ?? fin['totalCollectedPaise']) as num?)?.toInt() ?? 0,
      totalOutstandingPaise: ((json['totalOutstandingPaise'] ?? fin['totalOutstandingPaise']) as num?)?.toInt() ?? 0,
      overdueAmountPaise: ((json['overdueRentPaise'] ?? fin['overdueAmountPaise']) as num?)?.toInt() ?? 0,
    );
  }
}

@immutable
class PropertyModel {
  const PropertyModel({
    required this.id,
    required this.name,
    required this.category,
    required this.propertyType,
    required this.addressLine1,
    required this.city,
    required this.state,
    this.totalAreaSqft,
  });

  final String id;
  final String name;
  final String category;
  final String propertyType;
  final String addressLine1;
  final String city;
  final String state;
  final num? totalAreaSqft;

  factory PropertyModel.fromJson(Map<String, dynamic> json) {
    final wh = json['warehouseSummary'] as Map<String, dynamic>?;
    return PropertyModel(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      category: (json['category'] as String?) ?? 'RESIDENTIAL',
      propertyType: ((json['propertySubtype'] ?? json['propertyType']) as String?) ?? '',
      addressLine1: (json['addressLine1'] as String?) ?? '',
      city: (json['city'] as String?) ?? '',
      state: (json['state'] as String?) ?? '',
      totalAreaSqft: (json['totalAreaSqft'] ?? wh?['totalArea']) as num?,
    );
  }
}

@immutable
class UnitModel {
  const UnitModel({
    required this.id,
    required this.propertyId,
    required this.unitNumber,
    required this.occupancyStatus,
    required this.monthlyRentPaise,
    required this.securityDepositPaise,
    this.floor,
    this.areaSqft,
    this.activeInvitationCode,
  });

  final String id;
  final String propertyId;
  final String unitNumber;
  final String occupancyStatus;
  final int monthlyRentPaise;
  final int securityDepositPaise;
  final String? floor;
  final num? areaSqft;
  final String? activeInvitationCode;

  factory UnitModel.fromJson(Map<String, dynamic> json) {
    return UnitModel(
      id: (json['id'] as String?) ?? '',
      propertyId: (json['propertyId'] as String?) ?? '',
      unitNumber: ((json['unitCode'] ?? json['unitNumber']) as String?) ?? '',
      occupancyStatus: (json['occupancyStatus'] as String?) ?? 'VACANT',
      monthlyRentPaise: (json['monthlyRentPaise'] as num?)?.toInt() ?? 0,
      securityDepositPaise: (json['securityDepositPaise'] as num?)?.toInt() ?? 0,
      floor: (json['floorLabel'] ?? json['floor']) as String?,
      areaSqft: (json['areaValue'] ?? json['areaSqft']) as num?,
      activeInvitationCode: json['activeInvitationCode'] as String?,
    );
  }
}

@immutable
class TenancyModel {
  const TenancyModel({
    required this.id,
    required this.propertyId,
    required this.unitId,
    required this.status,
    required this.joiningDate,
    required this.monthlyRentPaise,
    required this.securityDepositPaise,
    this.nextDueDate,
    this.propertyName,
    this.unitNumber,
    this.tenantName,
  });

  final String id;
  final String propertyId;
  final String unitId;
  final String status;
  final String joiningDate;
  final int monthlyRentPaise;
  final int securityDepositPaise;
  final String? nextDueDate;
  final String? propertyName;
  final String? unitNumber;
  final String? tenantName;

  factory TenancyModel.fromJson(Map<String, dynamic> json) {
    return TenancyModel(
      id: (json['id'] as String?) ?? '',
      propertyId: (json['propertyId'] as String?) ?? '',
      unitId: (json['unitId'] as String?) ?? '',
      status: (json['status'] as String?) ?? '',
      joiningDate: (json['joiningDate'] as String?) ?? '',
      monthlyRentPaise: (json['monthlyRentPaise'] as num?)?.toInt() ?? 0,
      securityDepositPaise: (json['securityDepositPaise'] as num?)?.toInt() ?? 0,
      nextDueDate: json['nextDueDate'] as String?,
      propertyName: json['propertyName'] as String?,
      unitNumber: (json['unitCode'] ?? json['unitNumber']) as String?,
      tenantName: json['tenantName'] as String?,
    );
  }
}

@immutable
class BillModel {
  const BillModel({
    required this.id,
    required this.billNumber,
    required this.dueDate,
    required this.status,
    required this.totalAmountPaise,
    required this.paidAmountPaise,
    required this.outstandingAmountPaise,
    this.propertyName,
    this.unitNumber,
    this.tenantName,
  });

  final String id;
  final String billNumber;
  final String dueDate;
  final String status;
  final int totalAmountPaise;
  final int paidAmountPaise;
  final int outstandingAmountPaise;
  final String? propertyName;
  final String? unitNumber;
  final String? tenantName;

  factory BillModel.fromJson(Map<String, dynamic> json) {
    return BillModel(
      id: (json['id'] as String?) ?? '',
      billNumber: (json['billNumber'] as String?) ?? '',
      dueDate: (json['dueDate'] as String?) ?? '',
      status: (json['status'] as String?) ?? 'DRAFT',
      totalAmountPaise: (json['totalAmountPaise'] as num?)?.toInt() ?? 0,
      paidAmountPaise: (json['paidAmountPaise'] as num?)?.toInt() ?? 0,
      outstandingAmountPaise: ((json['balancePaise'] ?? json['outstandingAmountPaise']) as num?)?.toInt() ?? 0,
      propertyName: json['propertyName'] as String?,
      unitNumber: (json['unitCode'] ?? json['unitNumber']) as String?,
      tenantName: json['tenantName'] as String?,
    );
  }
}

@immutable
class PaymentModel {
  const PaymentModel({
    required this.id,
    required this.billId,
    required this.amountPaise,
    required this.paymentMode,
    required this.paymentChannel,
    required this.verificationStatus,
    this.paidAt,
    this.createdAt,
    this.billNumber,
    this.tenantName,
    this.receiptNumber,
    this.isDemoMode = false,
  });

  final String id;
  final String billId;
  final int amountPaise;
  final String paymentMode;
  final String paymentChannel;
  final String verificationStatus;
  final String? paidAt;
  final String? createdAt;
  final String? billNumber;
  final String? tenantName;
  final String? receiptNumber;
  final bool isDemoMode;

  factory PaymentModel.fromJson(Map<String, dynamic> json) {
    return PaymentModel(
      id: (json['id'] as String?) ?? '',
      billId: (json['billId'] as String?) ?? '',
      amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
      paymentMode: ((json['paymentMethod'] ?? json['paymentMode']) as String?) ?? '',
      paymentChannel: ((json['paymentSource'] ?? json['paymentChannel']) as String?) ?? '',
      verificationStatus: ((json['status'] ?? json['verificationStatus']) as String?) ?? 'PENDING',
      paidAt: json['paidAt'] as String?,
      createdAt: json['createdAt'] as String?,
      billNumber: json['billNumber'] as String?,
      tenantName: json['tenantName'] as String?,
      receiptNumber: json['receiptNumber'] as String?,
      isDemoMode: json['isDemoMode'] == true || json['provider'] == 'DEMO',
    );
  }
}

@immutable
class DepositTransactionModel {
  const DepositTransactionModel({
    required this.id,
    required this.transactionType,
    required this.amountPaise,
    required this.description,
    required this.createdAt,
    this.paymentMethod,
  });

  final String id;
  final String transactionType;
  final int amountPaise;
  final String description;
  final String createdAt;
  final String? paymentMethod;

  factory DepositTransactionModel.fromJson(Map<String, dynamic> json) {
    return DepositTransactionModel(
      id: (json['id'] as String?) ?? '',
      transactionType: (json['transactionType'] as String?) ?? '',
      amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
      description: (json['description'] as String?) ?? '',
      createdAt: (json['createdAt'] as String?) ?? '',
      paymentMethod: json['paymentMethod'] as String?,
    );
  }
}

@immutable
class DepositModel {
  const DepositModel({
    required this.id,
    required this.expectedAmountPaise,
    required this.heldAmountPaise,
    required this.deductedAmountPaise,
    required this.refundedAmountPaise,
    required this.availableHeldPaise,
    required this.status,
    this.propertyName,
    this.unitNumber,
    this.tenantName,
    this.transactions = const [],
  });

  final String id;
  final int expectedAmountPaise;
  final int heldAmountPaise;
  final int deductedAmountPaise;
  final int refundedAmountPaise;
  final int availableHeldPaise;
  final String status;
  final String? propertyName;
  final String? unitNumber;
  final String? tenantName;
  final List<DepositTransactionModel> transactions;

  factory DepositModel.fromJson(Map<String, dynamic> json) {
    final held = (json['heldAmountPaise'] as num?)?.toInt() ?? 0;
    final ded = (json['deductedAmountPaise'] as num?)?.toInt() ?? 0;
    final ref = (json['refundedAmountPaise'] as num?)?.toInt() ?? 0;
    final rawTx = (json['transactions'] as List<dynamic>?) ?? const [];
    return DepositModel(
      id: (json['id'] as String?) ?? '',
      expectedAmountPaise: (json['expectedAmountPaise'] as num?)?.toInt() ?? 0,
      heldAmountPaise: held,
      deductedAmountPaise: ded,
      refundedAmountPaise: ref,
      availableHeldPaise: (json['availableHeldPaise'] as num?)?.toInt() ?? (held - ded - ref).clamp(0, held),
      status: (json['status'] as String?) ?? '',
      propertyName: json['propertyName'] as String?,
      unitNumber: (json['unitCode'] ?? json['unitNumber']) as String?,
      tenantName: json['tenantName'] as String?,
      transactions: rawTx.map((e) => DepositTransactionModel.fromJson(e as Map<String, dynamic>)).toList(),
    );
  }
}

@immutable
class ExpenseCategoryModel {
  const ExpenseCategoryModel({
    required this.id,
    required this.code,
    required this.name,
  });

  final String id;
  final String code;
  final String name;

  factory ExpenseCategoryModel.fromJson(Map<String, dynamic> json) {
    return ExpenseCategoryModel(
      id: (json['id'] as String?) ?? '',
      code: (json['code'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
    );
  }
}

@immutable
class ExpenseModel {
  const ExpenseModel({
    required this.id,
    required this.categoryId,
    required this.amountPaise,
    required this.expenseDate,
    required this.paymentMethod,
    required this.description,
    this.propertyId,
    this.propertyName,
    this.unitCode,
    this.categoryName,
  });

  final String id;
  final String categoryId;
  final int amountPaise;
  final String expenseDate;
  final String paymentMethod;
  final String description;
  final String? propertyId;
  final String? propertyName;
  final String? unitCode;
  final String? categoryName;

  factory ExpenseModel.fromJson(Map<String, dynamic> json) {
    return ExpenseModel(
      id: (json['id'] as String?) ?? '',
      categoryId: (json['categoryId'] as String?) ?? '',
      amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
      expenseDate: (json['expenseDate'] as String?) ?? '',
      paymentMethod: (json['paymentMethod'] as String?) ?? '',
      description: (json['description'] as String?) ?? '',
      propertyId: json['propertyId'] as String?,
      propertyName: json['propertyName'] as String?,
      unitCode: json['unitCode'] as String?,
      categoryName: json['categoryName'] as String?,
    );
  }
}

@immutable
class MaintenanceCommentModel {
  const MaintenanceCommentModel({
    required this.id,
    required this.authorRole,
    required this.message,
    required this.createdAt,
  });

  final String id;
  final String authorRole;
  final String message;
  final String createdAt;

  factory MaintenanceCommentModel.fromJson(Map<String, dynamic> json) {
    return MaintenanceCommentModel(
      id: (json['id'] as String?) ?? '',
      authorRole: ((json['authorRole'] ?? json['senderRole']) as String?) ?? 'USER',
      message: ((json['message'] ?? json['body']) as String?) ?? '',
      createdAt: (json['createdAt'] as String?) ?? '',
    );
  }
}

@immutable
class MaintenanceModel {
  const MaintenanceModel({
    required this.id,
    required this.title,
    required this.category,
    required this.priority,
    required this.description,
    required this.status,
    required this.createdAt,
    this.propertyName,
    this.unitCode,
    this.tenantName,
    this.comments = const [],
  });

  final String id;
  final String title;
  final String category;
  final String priority;
  final String description;
  final String status;
  final String createdAt;
  final String? propertyName;
  final String? unitCode;
  final String? tenantName;
  final List<MaintenanceCommentModel> comments;

  factory MaintenanceModel.fromJson(Map<String, dynamic> json) {
    final rawComments = (json['activityHistory'] as List<dynamic>?) ?? (json['comments'] as List<dynamic>?) ?? const [];
    return MaintenanceModel(
      id: (json['id'] as String?) ?? '',
      title: (json['title'] as String?) ?? '',
      category: (json['category'] as String?) ?? '',
      priority: (json['priority'] as String?) ?? 'MEDIUM',
      description: (json['description'] as String?) ?? '',
      status: (json['status'] as String?) ?? 'NEW',
      createdAt: (json['createdAt'] as String?) ?? '',
      propertyName: json['propertyName'] as String?,
      unitCode: json['unitCode'] as String?,
      tenantName: json['tenantName'] as String?,
      comments: rawComments.map((e) => MaintenanceCommentModel.fromJson(e as Map<String, dynamic>)).toList(),
    );
  }
}

@immutable
class ConversationModel {
  const ConversationModel({
    required this.id,
    required this.tenancyId,
    required this.subject,
    this.ownerName,
    this.tenantName,
    this.unreadCount = 0,
    this.lastMessageAt,
  });

  final String id;
  final String? tenancyId;
  final String subject;
  final String? ownerName;
  final String? tenantName;
  final int unreadCount;
  final String? lastMessageAt;

  factory ConversationModel.fromJson(Map<String, dynamic> json) {
    return ConversationModel(
      id: (json['id'] as String?) ?? '',
      tenancyId: json['tenancyId'] as String?,
      subject: (json['subject'] as String?) ?? 'Tenancy Discussion',
      ownerName: json['ownerName'] as String?,
      tenantName: json['tenantName'] as String?,
      unreadCount: (json['unreadCount'] as num?)?.toInt() ?? 0,
      lastMessageAt: json['lastMessageAt'] as String?,
    );
  }
}

@immutable
class MessageModel {
  const MessageModel({
    required this.id,
    required this.senderRole,
    required this.body,
    required this.createdAt,
  });

  final String id;
  final String senderRole;
  final String body;
  final String createdAt;

  factory MessageModel.fromJson(Map<String, dynamic> json) {
    return MessageModel(
      id: (json['id'] as String?) ?? '',
      senderRole: (json['senderRole'] as String?) ?? '',
      body: (json['body'] as String?) ?? '',
      createdAt: (json['createdAt'] as String?) ?? '',
    );
  }
}

@immutable
class GatewayAccountModel {
  const GatewayAccountModel({
    required this.id,
    required this.provider,
    required this.accountHolderName,
    required this.onboardingStatus,
    required this.settlementStatus,
    required this.isGatewayVerified,
    this.bankAccountLast4,
    this.bankIfsc,
    this.bankName,
    this.upiId,
  });

  final String id;
  final String provider;
  final String accountHolderName;
  final String onboardingStatus;
  final String settlementStatus;
  final bool isGatewayVerified;
  final String? bankAccountLast4;
  final String? bankIfsc;
  final String? bankName;
  final String? upiId;

  factory GatewayAccountModel.fromJson(Map<String, dynamic> json) {
    return GatewayAccountModel(
      id: (json['id'] as String?) ?? '',
      provider: ((json['provider'] ?? json['gatewayProvider']) as String?) ?? '',
      accountHolderName: (json['accountHolderName'] as String?) ?? '',
      onboardingStatus: (json['onboardingStatus'] as String?) ?? 'PENDING',
      settlementStatus: (json['settlementStatus'] as String?) ?? 'INACTIVE',
      isGatewayVerified: json['isGatewayVerified'] == true,
      bankAccountLast4: json['bankAccountLast4'] as String?,
      bankIfsc: (json['bankIfsc'] ?? json['ifscCode']) as String?,
      bankName: json['bankName'] as String?,
      upiId: json['upiId'] as String?,
    );
  }
}

@immutable
class SettlementRecordModel {
  const SettlementRecordModel({
    required this.id,
    required this.netAmountPaise,
    required this.grossAmountPaise,
    required this.status,
    required this.provider,
    this.settledAt,
  });

  final String id;
  final int netAmountPaise;
  final int grossAmountPaise;
  final String status;
  final String provider;
  final String? settledAt;

  factory SettlementRecordModel.fromJson(Map<String, dynamic> json) {
    return SettlementRecordModel(
      id: (json['id'] as String?) ?? '',
      netAmountPaise: (json['netAmountPaise'] as num?)?.toInt() ?? 0,
      grossAmountPaise: (json['grossAmountPaise'] as num?)?.toInt() ?? 0,
      status: (json['status'] as String?) ?? '',
      provider: (json['provider'] as String?) ?? '',
      settledAt: json['settledAt'] as String?,
    );
  }
}

@immutable
class DocumentModel {
  const DocumentModel({
    required this.id,
    required this.fileName,
    required this.documentCategory,
    required this.isSensitive,
    required this.createdAt,
  });

  final String id;
  final String fileName;
  final String documentCategory;
  final bool isSensitive;
  final String createdAt;

  factory DocumentModel.fromJson(Map<String, dynamic> json) {
    return DocumentModel(
      id: (json['id'] as String?) ?? '',
      fileName: (json['fileName'] as String?) ?? '',
      documentCategory: ((json['category'] ?? json['documentCategory']) as String?) ?? '',
      isSensitive: json['isSensitive'] == true,
      createdAt: (json['createdAt'] as String?) ?? '',
    );
  }
}

@immutable
class NotificationModel {
  const NotificationModel({
    required this.id,
    required this.title,
    required this.body,
    required this.isRead,
    required this.createdAt,
  });

  final String id;
  final String title;
  final String body;
  final bool isRead;
  final String createdAt;

  factory NotificationModel.fromJson(Map<String, dynamic> json) {
    return NotificationModel(
      id: (json['id'] as String?) ?? '',
      title: (json['title'] as String?) ?? '',
      body: (json['body'] as String?) ?? '',
      isRead: json['isRead'] == true,
      createdAt: (json['createdAt'] as String?) ?? '',
    );
  }
}
