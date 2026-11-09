import 'package:flutter/material.dart';
import 'package:talora_mobile/services/api_client.dart';
import 'package:talora_mobile/services/mobile_api.dart';
import 'package:talora_mobile/theme/app_theme.dart';

class OfferingsScreen extends StatefulWidget {
  const OfferingsScreen({
    super.key,
    required this.onSelectOffering,
    this.api = const PlatformMobileApi(),
  });

  final Future<void> Function(String? offeringId) onSelectOffering;
  final MobileApi api;

  @override
  State<OfferingsScreen> createState() => _OfferingsScreenState();
}

class _OfferingsScreenState extends State<OfferingsScreen> {
  bool _loading = true;
  final Set<String> _workingOfferingIds = {};
  List<Map<String, dynamic>> _available = [];
  Map<String, Map<String, dynamic>> _enrollments = {};
  String? _activeOfferingId;
  String? _error;
  String _query = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final results = await Future.wait([
        widget.api.get('/offerings?view=participation'),
        widget.api.getActiveOfferingId(),
      ]);
      final available = <Map<String, dynamic>>[];
      final enrollments = <String, Map<String, dynamic>>{};
      for (final item in (results[0]['data'] as List<dynamic>? ?? [])) {
        if (item is Map) {
          final offering = Map<String, dynamic>.from(item);
          final id = offering['id'];
          final saved = offering['enrollment'];
          if (id is String && saved is Map) {
            enrollments[id] = {
              ...Map<String, dynamic>.from(saved),
              'offeringId': id,
              'offering': offering,
            };
          } else {
            available.add(offering);
          }
        }
      }
      if (!mounted) return;
      setState(() {
        _available = available;
        _enrollments = enrollments;
        _activeOfferingId = results[1] as String?;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error =
            'We couldn’t load course offerings. Check your connection and try again.';
        _loading = false;
      });
    }
  }

  Future<void> _enroll(Map<String, dynamic> offering) async {
    final id = offering['id'] as String?;
    if (id == null || _workingOfferingIds.contains(id)) return;
    setState(() => _workingOfferingIds.add(id));
    try {
      final result =
          await widget.api.post('/me/enrollments', {'offeringId': id});
      final status = result['data']?['status'] as String?;
      if (status == 'ACTIVE') {
        try {
          await _selectOffering(id);
          _message('You’re enrolled in ${_courseTitle(offering)}.');
        } catch (_) {
          _message('You’re enrolled in ${_courseTitle(offering)}. Select it from your courses to make it current.');
        }
      } else if (status == 'PENDING') {
        _message(
            'Your request for ${_courseTitle(offering)} is waiting for approval.');
      } else {
        _message('Enrollment was saved, but its status could not be read. Refresh your courses.');
      }
      await _load();
    } on ApiException catch (error) {
      _message(error.statusCode == 403
          ? 'Verify your phone number before enrolling. If it is verified, ask a representative for help.'
          : error.statusCode == 409
              ? 'Your enrollment changed. Refresh the list and try again.'
              : 'We couldn’t enroll you. Check your connection and try again.');
    } catch (_) {
      _message('We couldn’t enroll you. Check your connection and try again.');
    } finally {
      if (mounted) setState(() => _workingOfferingIds.remove(id));
    }
  }

  Future<void> _withdraw(Map<String, dynamic> enrollment) async {
    final offeringId = enrollment['offeringId'] as String?;
    final offering = enrollment['offering'];
    if (offeringId == null || _workingOfferingIds.contains(offeringId)) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Withdraw from this course?'),
        content: Text(
            'You can request enrollment again later. ${_courseTitle(offering is Map ? Map<String, dynamic>.from(offering) : const {})}'),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Keep course')),
          FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Withdraw')),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() => _workingOfferingIds.add(offeringId));
    try {
      final result = await widget.api.delete('/me/enrollments/$offeringId');
      if (result['status'] != 'WITHDRAWN') {
        _message('Withdrawal was saved, but its status could not be read. Refresh your courses.');
        await _load();
        return;
      }
      if (_activeOfferingId == offeringId) {
        try {
          await _selectOffering(null);
        } catch (_) {
          _message('You withdrew, but the course switcher could not refresh. Reopen your courses.');
          await _load();
          return;
        }
      }
      _message('You withdrew from the course.');
      await _load();
    } on ApiException catch (error) {
      _message(error.statusCode == 409
          ? 'Your enrollment changed. Refresh and try again.'
          : 'We couldn’t withdraw you. Please try again.');
    } catch (_) {
      _message('We couldn’t withdraw you. Please try again.');
    } finally {
      if (mounted) setState(() => _workingOfferingIds.remove(offeringId));
    }
  }

  Future<void> _selectOffering(String? offeringId) async {
    await widget.onSelectOffering(offeringId);
    if (mounted) setState(() => _activeOfferingId = offeringId);
  }

  void _message(String value) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(value)));
  }

  List<Map<String, dynamic>> get _filteredAvailable {
    final query = _query.trim().toLowerCase();
    if (query.isEmpty) return _available;
    return _available.where((offering) {
      final parts = [
        _courseTitle(offering),
        _nestedName(offering, 'class'),
        _nestedName(offering, 'term'),
      ];
      return parts.any((part) => part.toLowerCase().contains(query));
    }).toList();
  }

  String _courseTitle(Map<String, dynamic> offering) {
    final unit = offering['unit'];
    if (unit is! Map) return 'Course offering';
    final code = unit['code'] as String? ?? '';
    final title = unit['title'] as String? ?? '';
    return [code, title].where((part) => part.isNotEmpty).join(' · ');
  }

  String _nestedName(Map<String, dynamic> offering, String key) {
    final nested = offering[key];
    if (nested is! Map) return '';
    return nested['name'] as String? ?? '';
  }

  @override
  Widget build(BuildContext context) {
    final enrollments = _enrollments.values.toList()
      ..sort((a, b) => (_statusOrder(a['status']) - _statusOrder(b['status'])));
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
          child: TextField(
            onChanged: (value) => setState(() => _query = value),
            textInputAction: TextInputAction.search,
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search),
              hintText: 'Search course, class, or term',
              labelText: 'Find a course',
            ),
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _load,
            child: _loading
                ? ListView(children: const [
                    SizedBox(height: 200),
                    Center(child: CircularProgressIndicator())
                  ])
                : _error != null
                    ? ListView(padding: const EdgeInsets.all(24), children: [
                        const SizedBox(height: 70),
                        const Icon(Icons.cloud_off_outlined,
                            size: 40, color: AppTheme.textSecondary),
                        const SizedBox(height: 12),
                        Text(_error!, textAlign: TextAlign.center),
                        const SizedBox(height: 16),
                        Center(
                            child: OutlinedButton.icon(
                                onPressed: _load,
                                icon: const Icon(Icons.refresh),
                                label: const Text('Try again'))),
                      ])
                    : ListView(
                        padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
                        children: [
                            if (enrollments.isNotEmpty) ...[
                              const Text('Your courses',
                                  style: TextStyle(
                                      fontSize: 18,
                                      fontWeight: FontWeight.w700)),
                              const SizedBox(height: 8),
                              ...enrollments.map(_enrollmentCard),
                              const SizedBox(height: 16),
                            ],
                            const Text('Available courses',
                                style: TextStyle(
                                    fontSize: 18, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 8),
                            if (_filteredAvailable.isEmpty)
                              _emptyAvailable()
                            else
                              ..._filteredAvailable.map(_availableCard),
                          ]),
          ),
        ),
      ],
    );
  }

  int _statusOrder(dynamic status) => switch (status) {
        'ACTIVE' => 0,
        'PENDING' => 1,
        _ => 2,
      };

  Widget _enrollmentCard(Map<String, dynamic> enrollment) {
    final offering = enrollment['offering'] is Map
        ? Map<String, dynamic>.from(enrollment['offering'] as Map)
        : <String, dynamic>{};
    final id = enrollment['offeringId'] as String? ?? '';
    final status = enrollment['status'] as String? ?? 'UNKNOWN';
    final active = status == 'ACTIVE';
    final pending = status == 'PENDING';
    final selected = id == _activeOfferingId;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(_courseTitle(offering),
              style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(
              '${_nestedName(offering, 'class')} · ${_nestedName(offering, 'term')}',
              style: const TextStyle(color: AppTheme.textSecondary)),
          const SizedBox(height: 10),
          Wrap(
              spacing: 8,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Chip(
                    label: Text(_statusLabel(status)),
                    visualDensity: VisualDensity.compact),
                if (active)
                  selected
                      ? const Chip(
                          label: Text('Current course'),
                          visualDensity: VisualDensity.compact)
                      : TextButton(
                          onPressed: () => _selectOffering(id),
                          child: const Text('Use this course')),
                if (active || pending)
                  TextButton(
                    onPressed: _workingOfferingIds.contains(id)
                        ? null
                        : () => _withdraw(enrollment),
                    child: const Text('Withdraw'),
                  ),
                if (!active && !pending)
                  TextButton(
                    onPressed: _workingOfferingIds.contains(id)
                        ? null
                        : () => _enroll(offering),
                    child: Text(_workingOfferingIds.contains(id)
                        ? 'Saving…'
                        : 'Try enrollment again'),
                  ),
              ]),
          if (status == 'DENIED' && enrollment['decisionReason'] is String)
            Text(enrollment['decisionReason'] as String,
                style: const TextStyle(color: AppTheme.textSecondary)),
          if (!active && !pending)
            Text(
              offering['requiresEnrollmentApproval'] == true
                  ? 'Current rule: approval required.'
                  : 'Current rule: automatic acceptance.',
              style: const TextStyle(color: AppTheme.textSecondary),
            ),
        ]),
      ),
    );
  }

  Widget _availableCard(Map<String, dynamic> offering) {
    final id = offering['id'] as String? ?? '';
    final pending = _workingOfferingIds.contains(id);
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(_courseTitle(offering),
              style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(
              '${_nestedName(offering, 'class')} · ${_nestedName(offering, 'term')}',
              style: const TextStyle(color: AppTheme.textSecondary)),
          const SizedBox(height: 8),
          Text(
              offering['requiresEnrollmentApproval'] == true
                  ? 'Enrollment requires representative approval.'
                  : 'Enrollment is accepted automatically.',
              style:
                  const TextStyle(fontSize: 13, color: AppTheme.textSecondary)),
          const SizedBox(height: 10),
          FilledButton.icon(
            onPressed: pending ? null : () => _enroll(offering),
            icon: pending
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.add),
            label: Text(pending
                ? 'Saving…'
                : offering['requiresEnrollmentApproval'] == true
                    ? 'Request to enroll'
                    : 'Enroll'),
          ),
        ]),
      ),
    );
  }

  Widget _emptyAvailable() => Padding(
        padding: const EdgeInsets.symmetric(vertical: 26),
        child: Column(children: [
          const Icon(Icons.menu_book_outlined,
              size: 36, color: AppTheme.textSecondary),
          const SizedBox(height: 10),
          Text(
              _query.isEmpty
                  ? 'No courses are open for enrollment.'
                  : 'No courses match “$_query”.',
              textAlign: TextAlign.center),
          if (_query.isNotEmpty)
            TextButton(
                onPressed: () => setState(() => _query = ''),
                child: const Text('Clear search')),
        ]),
      );

  String _statusLabel(String status) => switch (status) {
        'ACTIVE' => 'Enrolled',
        'PENDING' => 'Awaiting approval',
        'DENIED' => 'Request declined',
        'WITHDRAWN' => 'Withdrawn',
        'REMOVED' => 'Removed',
        _ => 'Enrollment status unavailable',
      };
}
