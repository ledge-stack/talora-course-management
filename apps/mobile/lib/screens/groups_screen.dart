import 'package:flutter/material.dart';
import 'package:talora_mobile/services/api_client.dart';
import 'package:talora_mobile/theme/app_theme.dart';

class GroupsScreen extends StatefulWidget {
  const GroupsScreen({super.key, required this.offeringId});

  final String? offeringId;

  @override
  State<GroupsScreen> createState() => _GroupsScreenState();
}

class _GroupsScreenState extends State<GroupsScreen> {
  bool _loading = true;
  bool _working = false;
  String? _error;
  List<Map<String, dynamic>> _groups = [];
  final Map<String, String?> _leaderPhones = {};
  final Map<String, List<Map<String, dynamic>>> _members = {};

  @override
  void initState() {
    super.initState();
    _loadGroups();
  }

  @override
  void didUpdateWidget(covariant GroupsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.offeringId != widget.offeringId) {
      _leaderPhones.clear();
      _members.clear();
      _loadGroups();
    }
  }

  Future<void> _loadGroups() async {
    final offeringId = widget.offeringId;
    if (offeringId == null) {
      setState(() {
        _groups = [];
        _error = null;
        _loading = false;
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final response = await ApiClient.get('/offerings/$offeringId/groups');
      final data = response['data'] as List<dynamic>? ?? [];
      if (!mounted) return;
      final memberGroupIds = data
          .whereType<Map<String, dynamic>>()
          .where((group) => group['isMember'] == true)
          .map((group) => group['id'] as String)
          .toSet();
      setState(() {
        _groups = data.cast<Map<String, dynamic>>();
        _leaderPhones
            .removeWhere((groupId, _) => memberGroupIds.contains(groupId));
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error =
            'We couldn’t load groups. Check your connection and try again.';
        _loading = false;
      });
    }
  }

  Future<void> _createGroup() async {
    final offeringId = widget.offeringId;
    if (offeringId == null || _working) return;
    setState(() => _working = true);
    try {
      await ApiClient.post('/offerings/$offeringId/groups', {});
      await _loadGroups();
      _showMessage('Your group is ready. Invite classmates to join.');
    } on ApiException catch (error) {
      _showMessage(error.statusCode == 409
          ? 'You are already in a group for this course.'
          : 'We couldn’t create a group. Please try again.');
    } catch (_) {
      _showMessage('We couldn’t create a group. Please try again.');
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _joinGroup(Map<String, dynamic> group) async {
    if (_working) return;
    setState(() => _working = true);
    try {
      final response = await ApiClient.post('/groups/${group['id']}/join', {});
      await _loadGroups();
      _showMessage(
          response['message'] as String? ?? 'Your group request was sent.');
    } on ApiException catch (error) {
      await _loadGroups();
      _showMessage(error.statusCode == 409
          ? 'You are already in a group or have a pending request.'
          : 'We couldn’t join this group. Check that it has space and try again.');
    } catch (_) {
      _showMessage('We couldn’t join this group. Please try again.');
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _showLeaderContact(String groupId) async {
    try {
      final response = await ApiClient.get('/groups/$groupId/contact');
      final phoneNumber = response['data']?['phoneNumber'] as String?;
      if (!mounted) return;
      setState(() => _leaderPhones[groupId] = phoneNumber);
      if (phoneNumber == null || phoneNumber.isEmpty) {
        _showMessage('The group leader has not verified a phone number yet.');
      }
    } catch (_) {
      _showMessage(
          'Leader contact is unavailable right now. Please try again.');
    }
  }

  Future<void> _loadMembers(String groupId) async {
    try {
      final response = await ApiClient.get('/groups/$groupId/members/list');
      final data = response['data'] as List<dynamic>? ?? [];
      if (!mounted) return;
      setState(() => _members[groupId] = data.cast<Map<String, dynamic>>());
    } catch (_) {
      _showMessage('We couldn’t load your group members. Please try again.');
    }
  }

  void _showMessage(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    if (widget.offeringId == null) return _noOffering();
    return RefreshIndicator(
      onRefresh: _loadGroups,
      child: _loading
          ? ListView(children: const [
              SizedBox(height: 220),
              Center(child: CircularProgressIndicator())
            ])
          : _error != null
              ? ListView(
                  padding: const EdgeInsets.all(24),
                  children: [
                    const SizedBox(height: 90),
                    const Icon(Icons.cloud_off_outlined,
                        size: 40, color: AppTheme.textSecondary),
                    const SizedBox(height: 12),
                    Text(_error!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: AppTheme.textSecondary)),
                    const SizedBox(height: 16),
                    Center(
                        child: OutlinedButton.icon(
                            onPressed: _loadGroups,
                            icon: const Icon(Icons.refresh),
                            label: const Text('Try again'))),
                  ],
                )
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 20, 16, 32),
                  children: [
                    const Text('Find your group',
                        style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w700,
                            color: AppTheme.textPrimary)),
                    const SizedBox(height: 6),
                    const Text(
                        'Find a group for this course, or start one and invite classmates.',
                        style: TextStyle(
                            color: AppTheme.textSecondary, height: 1.4)),
                    const SizedBox(height: 18),
                    if (_groups.any((group) => group['isMember'] == true))
                      _myGroupBanner(_groups
                          .firstWhere((group) => group['isMember'] == true)),
                    if (!_groups.any((group) => group['isMember'] == true)) ...[
                      FilledButton.icon(
                        onPressed: _working ? null : _createGroup,
                        icon: const Icon(Icons.add),
                        label: const Text('Create a group'),
                      ),
                      const SizedBox(height: 8),
                      const Text(
                          'Talora assigns the next available group number automatically.',
                          style: TextStyle(
                              fontSize: 12, color: AppTheme.textSecondary)),
                    ],
                    const SizedBox(height: 20),
                    if (_groups.isEmpty)
                      _emptyGroups()
                    else ...[
                      Text(
                          '${_groups.length} ${_groups.length == 1 ? 'group' : 'groups'}',
                          style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                              color: AppTheme.textPrimary)),
                      const SizedBox(height: 10),
                      ..._groups.map(_groupCard),
                    ],
                  ],
                ),
    );
  }

  Widget _noOffering() => ListView(
        padding: const EdgeInsets.all(24),
        children: const [
          SizedBox(height: 90),
          Icon(Icons.school_outlined, size: 42, color: AppTheme.textSecondary),
          SizedBox(height: 14),
          Text('No course selected',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          SizedBox(height: 8),
          Text(
              'Open Courses to find and enroll in a course offering before viewing groups.',
              textAlign: TextAlign.center,
              style: TextStyle(color: AppTheme.textSecondary)),
        ],
      );

  Widget _emptyGroups() => const Card(
        child: Padding(
          padding: EdgeInsets.all(22),
          child: Column(children: [
            Icon(Icons.groups_outlined,
                size: 36, color: AppTheme.textSecondary),
            SizedBox(height: 10),
            Text('No groups yet',
                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            SizedBox(height: 5),
            Text('Start one for your classmates, or check back later.',
                textAlign: TextAlign.center,
                style: TextStyle(color: AppTheme.textSecondary)),
          ]),
        ),
      );

  Widget _myGroupBanner(Map<String, dynamic> group) {
    final groupId = group['id'] as String;
    final members = _members[groupId];
    return Card(
      color: AppTheme.primaryColor.withValues(alpha: .12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Row(children: [
            Icon(Icons.verified_outlined, color: AppTheme.primaryColor),
            SizedBox(width: 8),
            Text('You’re in this group',
                style: TextStyle(fontWeight: FontWeight.w700))
          ]),
          const SizedBox(height: 6),
          Text('${group['name']} · ${group['members']} members',
              style: const TextStyle(color: AppTheme.textSecondary)),
          TextButton.icon(
            onPressed: members == null
                ? () => _loadMembers(groupId)
                : () => setState(() => _members.remove(groupId)),
            icon: Icon(
                members == null ? Icons.people_outline : Icons.expand_less),
            label: Text(
                members == null ? 'View my group members' : 'Hide members'),
          ),
          if (members != null)
            ...members.map((member) => Padding(
                  padding: const EdgeInsets.symmetric(vertical: 3),
                  child: Row(children: [
                    Icon(
                        member['isLeader'] == true
                            ? Icons.star_outline
                            : Icons.person_outline,
                        size: 18,
                        color: AppTheme.textSecondary),
                    const SizedBox(width: 8),
                    Text(
                        '${member['fullName']}${member['isLeader'] == true ? ' · leader' : ''}')
                  ]),
                )),
        ]),
      ),
    );
  }

  Widget _groupCard(Map<String, dynamic> group) {
    final id = group['id'] as String;
    final joined = group['isMember'] == true;
    final pending = group['hasPendingRequest'] == true;
    final memberCount = group['members'] as num? ?? 0;
    final reservedSeats = group['reservedSeats'] as num? ?? 0;
    final capacity = group['capacity'] as num? ?? 0;
    final full = memberCount + reservedSeats >= capacity;
    final openPlaces =
        (capacity - memberCount - reservedSeats).clamp(0, capacity);
    final closed = group['isOpen'] != true;
    final locked = group['isLocked'] == true;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                  Text(group['name'] as String? ?? 'Course group',
                      style: const TextStyle(
                          fontSize: 17, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  Text('Led by ${group['leader'] ?? 'classmate'}',
                      style: const TextStyle(color: AppTheme.textSecondary)),
                ])),
            _statusChip(joined
                ? 'Your group'
                : pending
                    ? 'Request pending'
                    : full
                        ? 'Full'
                        : closed
                            ? 'Approval needed'
                            : 'Open'),
          ]),
          const SizedBox(height: 12),
          Row(children: [
            const Icon(Icons.people_outline,
                size: 18, color: AppTheme.textSecondary),
            const SizedBox(width: 6),
            Expanded(
                child: Text(
                    reservedSeats > 0
                        ? '$memberCount members · $reservedSeats reserved · $openPlaces places open'
                        : '$memberCount of $capacity members',
                    style: const TextStyle(color: AppTheme.textSecondary)))
          ]),
          if (!joined && !pending && !full && !locked) ...[
            const SizedBox(height: 14),
            FilledButton(
              onPressed: _working ? null : () => _joinGroup(group),
              child: Text(closed ? 'Request to join' : 'Join group'),
            ),
            if (closed)
              const Padding(
                padding: EdgeInsets.only(top: 4),
                child: Text(
                    'This group requires the leader’s approval. You can view their verified number before requesting.',
                    style:
                        TextStyle(fontSize: 12, color: AppTheme.textSecondary)),
              ),
          ],
          if (!joined &&
              closed &&
              !locked &&
              !full &&
              (pending || _leaderPhones.containsKey(id))) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () => _showLeaderContact(id),
              icon: const Icon(Icons.phone_outlined, size: 18),
              label:
                  Text(pending ? 'Contact group leader' : 'View leader number'),
            ),
          ] else if (!joined && closed && !locked && !full && !pending) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () => _showLeaderContact(id),
              icon: const Icon(Icons.phone_outlined, size: 18),
              label: Text(_leaderPhones.containsKey(id)
                  ? 'Refresh leader number'
                  : 'View leader number'),
            ),
          ],
          if (_leaderPhones.containsKey(id)) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                  color: AppTheme.backgroundBase,
                  borderRadius: BorderRadius.circular(10)),
              child: Row(children: [
                const Icon(Icons.phone,
                    size: 18, color: AppTheme.textSecondary),
                const SizedBox(width: 8),
                Expanded(
                    child: _leaderPhones[id] == null
                        ? const Text('Leader has not verified a phone number.',
                            style: TextStyle(
                                color: AppTheme.textSecondary, fontSize: 13))
                        : SelectableText(_leaderPhones[id]!,
                            style:
                                const TextStyle(fontWeight: FontWeight.w600))),
              ]),
            ),
          ],
        ]),
      ),
    );
  }

  Widget _statusChip(String label) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
        decoration: BoxDecoration(
            color: AppTheme.primaryColor.withValues(alpha: .14),
            borderRadius: BorderRadius.circular(20)),
        child: Text(label,
            style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: AppTheme.primaryColor)),
      );
}
