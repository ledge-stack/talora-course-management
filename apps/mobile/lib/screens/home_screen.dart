import 'package:flutter/material.dart';
import 'package:talora_mobile/services/api_client.dart';
import 'package:talora_mobile/services/mobile_api.dart';
import 'package:talora_mobile/theme/app_theme.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen(
      {super.key,
      this.api = const PlatformMobileApi(),
      this.onVerifySchoolEmail});

  final MobileApi api;
  final VoidCallback? onVerifySchoolEmail;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _notifications = [];
  final Set<String> _readingIds = {};

  @override
  void initState() {
    super.initState();
    _loadNotifications();
  }

  Future<void> _loadNotifications() async {
    if (mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final response = await widget.api.get('/notifications?limit=20');
      final data = (response['data'] as List<dynamic>? ?? [])
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList();
      if (!mounted) return;
      setState(() {
        _notifications = data;
        _loading = false;
      });
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.statusCode == 403
            ? 'Verify your school webmail to view private course updates.'
            : 'We couldn’t load notifications. Check your connection and try again.';
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error =
            'We couldn’t load notifications. Check your connection and try again.';
        _loading = false;
      });
    }
  }

  Future<void> _markRead(Map<String, dynamic> notification) async {
    final id = notification['id'] as String?;
    if (id == null ||
        notification['isRead'] == true ||
        _readingIds.contains(id)) {
      return;
    }
    setState(() => _readingIds.add(id));
    try {
      await widget.api.patch('/notifications/$id/read', {});
      if (!mounted) return;
      setState(() {
        notification['isRead'] = true;
        _readingIds.remove(id);
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _readingIds.remove(id));
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text('We couldn’t mark this update as read. Try again.')),
      );
    }
  }

  String _time(dynamic raw) {
    final date = raw is String ? DateTime.tryParse(raw)?.toLocal() : null;
    if (date == null) return 'Date unavailable';
    final now = DateTime.now();
    final difference = now.difference(date);
    if (difference.inMinutes < 1) return 'Just now';
    if (difference.inHours < 1) return '${difference.inMinutes}m ago';
    if (difference.inDays < 1) return '${difference.inHours}h ago';
    return '${date.day}/${date.month}/${date.year}';
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
        onRefresh: _loadNotifications,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const Text('Your notifications',
                style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w700,
                    color: AppTheme.textPrimary)),
            const SizedBox(height: 6),
            const Text('Course announcements, assignments, and group activity.',
                style: TextStyle(color: AppTheme.textSecondary)),
            const SizedBox(height: 18),
            if (_loading)
              const Padding(
                  padding: EdgeInsets.only(top: 80),
                  child: Center(child: CircularProgressIndicator()))
            else if (_error != null)
              _errorState()
            else if (_notifications.isEmpty)
              _emptyState()
            else
              ..._notifications.map(_notificationTile),
          ],
        ),
      );

  Widget _notificationTile(Map<String, dynamic> item) {
    final id = item['id'] as String? ?? '';
    final read = item['isRead'] == true;
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        leading: Icon(
            read
                ? Icons.notifications_none
                : Icons.notifications_active_outlined,
            color: read ? AppTheme.textSecondary : AppTheme.primaryColor),
        title: Text(item['title'] as String? ?? 'Course update',
            style: TextStyle(
                fontWeight: read ? FontWeight.w500 : FontWeight.w700)),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 5),
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(item['message'] as String? ?? '',
                style: const TextStyle(color: AppTheme.textSecondary)),
            const SizedBox(height: 5),
            Text(_time(item['createdAt']),
                style: const TextStyle(
                    fontSize: 12, color: AppTheme.textSecondary)),
          ]),
        ),
        trailing: read
            ? null
            : IconButton(
                tooltip: 'Mark as read',
                onPressed:
                    _readingIds.contains(id) ? null : () => _markRead(item),
                icon: _readingIds.contains(id)
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.done),
              ),
      ),
    );
  }

  Widget _errorState() => Padding(
        padding: const EdgeInsets.only(top: 70),
        child: Column(children: [
          const Icon(Icons.cloud_off_outlined,
              size: 40, color: AppTheme.textSecondary),
          const SizedBox(height: 12),
          Text(_error!, textAlign: TextAlign.center),
          const SizedBox(height: 14),
          OutlinedButton.icon(
              onPressed: _loadNotifications,
              icon: const Icon(Icons.refresh),
              label: const Text('Try again')),
          if (_error!.contains('school webmail') &&
              widget.onVerifySchoolEmail != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: FilledButton.icon(
                onPressed: widget.onVerifySchoolEmail,
                icon: const Icon(Icons.mark_email_read_outlined),
                label: const Text('Verify school webmail'),
              ),
            ),
        ]),
      );

  Widget _emptyState() => const Padding(
        padding: EdgeInsets.only(top: 70),
        child: Column(children: [
          Icon(Icons.notifications_none,
              size: 42, color: AppTheme.textSecondary),
          SizedBox(height: 12),
          Text('You’re all caught up.',
              style: TextStyle(fontWeight: FontWeight.w600)),
          SizedBox(height: 6),
          Text('New course updates will appear here.',
              textAlign: TextAlign.center,
              style: TextStyle(color: AppTheme.textSecondary)),
        ]),
      );
}
