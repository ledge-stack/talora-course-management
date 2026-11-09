import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:talora_mobile/screens/coursework_screen.dart';
import 'package:talora_mobile/screens/home_screen.dart';
import 'package:talora_mobile/screens/offerings_screen.dart';
import 'package:talora_mobile/services/mobile_api.dart';

class _FakeMobileApi implements MobileApi {
  final List<Map<String, dynamic>> available = [
    {
      'id': 'offering-1',
      'unit': {'code': 'CS101', 'title': 'Foundations'},
      'class': {'name': 'Year 1'},
      'term': {'name': 'Semester 1'},
      'requiresEnrollmentApproval': false,
      'enrollment': null,
    },
  ];
  final Map<String, dynamic> assignment = {
    'id': 'assignment-1',
    'title': 'Group report',
    'description': 'Submit the final report.',
    'type': 'PROJECT',
    'dueDate': '2030-03-12T12:00:00.000Z',
    'submissions': <Map<String, dynamic>>[],
  };
  final List<String> calls = [];
  String? activeOfferingId;

  @override
  Future<dynamic> get(String endpoint) async {
    calls.add('GET $endpoint');
    if (endpoint == '/offerings?view=participation') {
      return {'data': available};
    }
    if (endpoint.startsWith('/announcements')) {
      return {
        'data': [
          {'title': 'Room change', 'content': 'Meet in Room 4.'},
        ],
      };
    }
    if (endpoint.startsWith('/assignments')) {
      return {
        'data': [assignment]
      };
    }
    if (endpoint.startsWith('/notifications')) {
      return {
        'data': [
          {
            'id': 'notification-1',
            'title': 'New assignment',
            'message': 'A report was posted.',
            'createdAt': '2030-03-01T12:00:00.000Z',
            'isRead': false,
          },
        ],
      };
    }
    return {'data': []};
  }

  @override
  Future<dynamic> post(String endpoint, Map<String, dynamic> body) async {
    calls.add('POST $endpoint ${body.toString()}');
    if (endpoint == '/me/enrollments') {
      final offering = available.firstWhere((item) => item['id'] == body['offeringId']);
      offering['enrollment'] = {'id': 'enrollment-1', 'status': 'ACTIVE', 'decisionReason': null};
      return {
        'data': {'id': 'enrollment-1', 'status': 'ACTIVE'}
      };
    }
    if (endpoint.endsWith('/submissions')) {
      assignment['submissions'] = [
        {'fileUrl': body['fileUrl'], 'submittedAt': '2030-03-01T12:00:00.000Z'},
      ];
      return {
        'data': {'id': 'submission-1'}
      };
    }
    return {'data': {}};
  }

  @override
  Future<dynamic> patch(String endpoint, Map<String, dynamic> body) async {
    calls.add('PATCH $endpoint');
    return {'data': {}};
  }

  @override
  Future<dynamic> delete(String endpoint,
      {Map<String, dynamic> body = const {}}) async {
    calls.add('DELETE $endpoint');
    if (endpoint.startsWith('/me/enrollments/')) {
      final id = endpoint.split('/').last;
      available.firstWhere((item) => item['id'] == id)['enrollment']['status'] = 'WITHDRAWN';
      return {'success': true, 'status': 'WITHDRAWN'};
    }
    return {'success': true};
  }

  @override
  Future<String?> getActiveOfferingId() async => activeOfferingId;

  @override
  Future<void> setActiveOfferingId(String offeringId) async {
    activeOfferingId = offeringId;
  }

  @override
  Future<void> clearActiveOfferingId() async {
    activeOfferingId = null;
  }
}

void main() {
  testWidgets('student can enroll in an offering and make it active',
      (tester) async {
    final api = _FakeMobileApi();
    String? selectedOfferingId;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: OfferingsScreen(
          api: api,
          onSelectOffering: (id) async {
            selectedOfferingId = id;
            if (id != null) await api.setActiveOfferingId(id);
          },
        ),
      ),
    ));
    await tester.pumpAndSettle();

    expect(find.text('CS101 · Foundations'), findsOneWidget);
    expect(find.text('Enrollment is accepted automatically.'), findsOneWidget);
    await tester.tap(find.text('Enroll'));
    await tester.pumpAndSettle();

    expect(selectedOfferingId, 'offering-1');
    expect(find.text('Current course'), findsOneWidget);
  });

  testWidgets('saved denial stays visible with a retry action', (tester) async {
    final api = _FakeMobileApi();
    api.available.first['enrollment'] = {
      'id': 'enrollment-1', 'status': 'DENIED',
      'decisionReason': 'Review your class assignment.',
    };
    await tester.pumpWidget(MaterialApp(home: Scaffold(
      body: OfferingsScreen(api: api, onSelectOffering: (_) async {}),
    )));
    await tester.pumpAndSettle();

    expect(find.text('Request declined'), findsOneWidget);
    expect(find.text('Review your class assignment.'), findsOneWidget);
    expect(find.text('Try enrollment again'), findsOneWidget);
    expect(find.text('Enroll'), findsNothing);
  });

  testWidgets('withdrawal returns the saved state and a retry action', (tester) async {
    final api = _FakeMobileApi();
    api.available.first['enrollment'] = {
      'id': 'enrollment-1', 'status': 'ACTIVE', 'decisionReason': null,
    };
    await tester.pumpWidget(MaterialApp(home: Scaffold(
      body: OfferingsScreen(api: api, onSelectOffering: (_) async {}),
    )));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Withdraw'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Withdraw').last);
    await tester.pumpAndSettle();

    expect(find.text('Withdrawn'), findsOneWidget);
    expect(find.text('Try enrollment again'), findsOneWidget);
    expect(api.calls, contains('DELETE /me/enrollments/offering-1'));
  });

  testWidgets(
      'coursework shows announcements and saves HTTPS group submissions',
      (tester) async {
    final api = _FakeMobileApi();
    await tester.pumpWidget(MaterialApp(
      home:
          Scaffold(body: CourseworkScreen(offeringId: 'offering-1', api: api)),
    ));
    await tester.pumpAndSettle();

    expect(find.text('Room change'), findsOneWidget);
    await tester.tap(find.text('Assignments'));
    await tester.pumpAndSettle();
    expect(find.text('Group report'), findsOneWidget);

    await tester.tap(find.text('Submit for group'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.byType(TextField), 'https://files.example.edu/group-report.pdf');
    await tester.tap(find.text('Submit'));
    await tester.pumpAndSettle();

    expect(
        api.calls.any(
            (call) => call.contains('/assignments/assignment-1/submissions')),
        isTrue);
    expect(find.text('Submitted for your group'), findsOneWidget);
  });

  testWidgets('notifications can be marked as read', (tester) async {
    final api = _FakeMobileApi();
    await tester
        .pumpWidget(MaterialApp(home: Scaffold(body: HomeScreen(api: api))));
    await tester.pumpAndSettle();

    expect(find.text('New assignment'), findsOneWidget);
    await tester.tap(find.byTooltip('Mark as read'));
    await tester.pumpAndSettle();

    expect(api.calls, contains('PATCH /notifications/notification-1/read'));
    expect(find.byTooltip('Mark as read'), findsNothing);
  });
}
