import 'package:flutter/material.dart';
import 'package:talora_mobile/services/api_client.dart';
import 'package:talora_mobile/services/mobile_api.dart';
import 'package:talora_mobile/theme/app_theme.dart';

class CourseworkScreen extends StatefulWidget {
  const CourseworkScreen({
    super.key,
    required this.offeringId,
    this.api = const PlatformMobileApi(),
  });

  final String? offeringId;
  final MobileApi api;

  @override
  State<CourseworkScreen> createState() => _CourseworkScreenState();
}

class _CourseworkScreenState extends State<CourseworkScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _announcements = [];
  List<Map<String, dynamic>> _assignments = [];
  final Set<String> _submittingIds = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant CourseworkScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.offeringId != widget.offeringId) _load();
  }

  Future<void> _load() async {
    final offeringId = widget.offeringId;
    if (!mounted) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    if (offeringId == null) {
      setState(() {
        _announcements = [];
        _assignments = [];
        _loading = false;
      });
      return;
    }
    try {
      final encoded = Uri.encodeQueryComponent(offeringId);
      final results = await Future.wait([
        widget.api.get('/announcements?offeringId=$encoded'),
        widget.api.get('/assignments?offeringId=$encoded'),
      ]);
      if (!mounted) return;
      setState(() {
        _announcements = _asMapList(results[0]['data']);
        _assignments = _asMapList(results[1]['data']);
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error is ApiException && error.statusCode == 403
            ? 'Course updates are available after your school webmail is verified.'
            : 'We couldn’t load course updates. Check your connection and try again.';
        _loading = false;
      });
    }
  }

  List<Map<String, dynamic>> _asMapList(dynamic value) =>
      (value as List<dynamic>? ?? [])
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList();

  Future<void> _submitAssignment(Map<String, dynamic> assignment) async {
    final id = assignment['id'] as String?;
    if (id == null || _submittingIds.contains(id)) return;
    final url = await showDialog<String>(
      context: context,
      builder: (_) => const _SubmitLinkDialog(),
    );
    if (url == null || !mounted) return;
    final parsed = Uri.tryParse(url);
    if (parsed == null ||
        parsed.scheme != 'https' ||
        parsed.host.isEmpty ||
        parsed.userInfo.isNotEmpty) {
      _message('Enter a valid HTTPS link without a username or password.');
      return;
    }
    setState(() => _submittingIds.add(id));
    try {
      await widget.api
          .post('/assignments/$id/submissions', {'fileUrl': parsed.toString()});
      await _load();
      _message('Your group’s submission was saved.');
    } on ApiException catch (error) {
      _message(error.statusCode == 403
          ? 'Join a group for this course and verify school webmail before submitting.'
          : error.statusCode == 400
              ? 'The submission link was not accepted. Check it and try again.'
              : 'We couldn’t save the submission. Check your connection and try again.');
    } catch (_) {
      _message(
          'We couldn’t save the submission. Check your connection and try again.');
    } finally {
      if (mounted) setState(() => _submittingIds.remove(id));
    }
  }

  void _message(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  String _date(dynamic raw) {
    final date = raw is String ? DateTime.tryParse(raw) : null;
    if (date == null) return 'Due date unavailable';
    final local = date.toLocal();
    return 'Due ${local.day}/${local.month}/${local.year}';
  }

  @override
  Widget build(BuildContext context) {
    if (widget.offeringId == null) return _noOffering();
    return DefaultTabController(
      length: 2,
      child: Column(children: [
        const TabBar(
            tabs: [Tab(text: 'Announcements'), Tab(text: 'Assignments')]),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? _errorView()
                  : TabBarView(children: [
                      _list(_announcements,
                          empty:
                              'No announcements have been posted for this course.',
                          itemBuilder: _announcementTile),
                      _list(_assignments,
                          empty:
                              'No assignments have been posted for this course.',
                          itemBuilder: _assignmentTile),
                    ]),
        ),
      ]),
    );
  }

  Widget _list(
    List<Map<String, dynamic>> items, {
    required String empty,
    required Widget Function(Map<String, dynamic>) itemBuilder,
  }) =>
      RefreshIndicator(
        onRefresh: _load,
        child: items.isEmpty
            ? ListView(children: [
                const SizedBox(height: 130),
                Center(
                    child: Text(empty,
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: AppTheme.textSecondary)))
              ])
            : ListView.builder(
                padding: const EdgeInsets.all(16),
                itemCount: items.length,
                itemBuilder: (context, index) => itemBuilder(items[index]),
              ),
      );

  Widget _announcementTile(Map<String, dynamic> item) {
    final author = item['author'];
    final authorName = author is Map ? author['fullName'] as String? : null;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
          padding: const EdgeInsets.all(16),
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(item['title'] as String? ?? 'Announcement',
                style:
                    const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
            if (authorName != null) ...[
              const SizedBox(height: 5),
              Text('Posted by $authorName',
                  style: const TextStyle(
                      color: AppTheme.textSecondary, fontSize: 12)),
            ],
            const SizedBox(height: 12),
            SelectableText(item['content'] as String? ?? '',
                style: const TextStyle(height: 1.45)),
          ])),
    );
  }

  Widget _assignmentTile(Map<String, dynamic> item) {
    final id = item['id'] as String? ?? '';
    final submissions = _asMapList(item['submissions']);
    final isSubmitted = submissions.isNotEmpty;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
          padding: const EdgeInsets.all(16),
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(item['title'] as String? ?? 'Assignment',
                style:
                    const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
            const SizedBox(height: 5),
            Text('${item['type'] ?? 'Assignment'} · ${_date(item['dueDate'])}',
                style: const TextStyle(
                    color: AppTheme.textSecondary, fontSize: 13)),
            if (item['description'] is String &&
                (item['description'] as String).isNotEmpty) ...[
              const SizedBox(height: 12),
              SelectableText(item['description'] as String,
                  style: const TextStyle(height: 1.45)),
            ],
            const SizedBox(height: 12),
            if (isSubmitted) ...[
              const Row(children: [
                Icon(Icons.check_circle_outline,
                    size: 18, color: AppTheme.success),
                SizedBox(width: 8),
                Text('Submitted for your group')
              ]),
              const SizedBox(height: 6),
              SelectableText(submissions.first['fileUrl'] as String? ?? '',
                  style: const TextStyle(color: AppTheme.textSecondary)),
              const SizedBox(height: 4),
            ],
            OutlinedButton.icon(
              onPressed: _submittingIds.contains(id)
                  ? null
                  : () => _submitAssignment(item),
              icon: _submittingIds.contains(id)
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2))
                  : Icon(isSubmitted
                      ? Icons.edit_outlined
                      : Icons.upload_outlined),
              label: Text(_submittingIds.contains(id)
                  ? 'Saving…'
                  : isSubmitted
                      ? 'Update submission'
                      : 'Submit for group'),
            ),
          ])),
    );
  }

  Widget _errorView() => ListView(padding: const EdgeInsets.all(24), children: [
        const SizedBox(height: 80),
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
      ]);

  Widget _noOffering() =>
      ListView(padding: const EdgeInsets.all(24), children: const [
        SizedBox(height: 90),
        Icon(Icons.school_outlined, size: 42, color: AppTheme.textSecondary),
        SizedBox(height: 14),
        Text('Choose a course first',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        SizedBox(height: 8),
        Text(
            'Enroll in a course offering to see its announcements and assignments.',
            textAlign: TextAlign.center,
            style: TextStyle(color: AppTheme.textSecondary)),
      ]);
}

class _SubmitLinkDialog extends StatefulWidget {
  const _SubmitLinkDialog();

  @override
  State<_SubmitLinkDialog> createState() => _SubmitLinkDialogState();
}

class _SubmitLinkDialogState extends State<_SubmitLinkDialog> {
  final TextEditingController _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Submit for your group'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
                'Paste a secure HTTPS link to the group’s file. All group members can access this submission.'),
            const SizedBox(height: 12),
            TextField(
              controller: _controller,
              autofocus: true,
              keyboardType: TextInputType.url,
              textInputAction: TextInputAction.done,
              decoration: const InputDecoration(
                  labelText: 'Submission link', hintText: 'https://…'),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel')),
          FilledButton(
              onPressed: () => Navigator.pop(context, _controller.text.trim()),
              child: const Text('Submit')),
        ],
      );
}
