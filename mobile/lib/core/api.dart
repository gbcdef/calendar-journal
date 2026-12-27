import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'problem.dart';

typedef Json = Map<String, dynamic>;
List<Json> maps(dynamic items) => (items as List? ?? []).cast<Json>();
const prefix = '/api/calendar-journal/';
final moment = RegExp(
  r'!\[[^\]\n]*\]\(dayone-moment:/{1,2}(?:(?:photo|audio|video|pdf)/)?([\w-]+)\)',
  caseSensitive: false,
);

// Local file handles can only originate from the system picker in this profile.
Json serverEntry(Json value) => {
  for (final k in [
    'id',
    'rev',
    'book',
    'date',
    'zone',
    'text',
    'tags',
    'star',
    'pin',
    'place',
    'address',
    'hasLocation',
    'coordinates',
    'temperature',
    'weather',
  ])
    if (value.containsKey(k)) k: value[k],
  'media': [
    for (final m in maps(value['media']))
      {
        for (final k in [
          'identifier',
          'kind',
          'width',
          'height',
          'src',
          'thumb',
        ])
          if (m.containsKey(k)) k: m[k],
        if (m['extension'] is String &&
            RegExp(r'^[a-zA-Z0-9]{1,8}$').hasMatch(m['extension']))
          'extension': m['extension'],
      },
  ],
};

class ApiError implements Exception {
  final int status;
  final String message;
  final String? language;
  final JournalMessage? reason;
  ApiError(this.status, this.message, {this.language, this.reason});
  @override
  String toString() => message;
}

String serverOrigin(String input) {
  final uri = Uri.tryParse(input.trim());
  if (uri == null ||
      (uri.scheme != 'https' &&
          !(uri.scheme == 'http' &&
              ['127.0.0.1', 'localhost', '[::1]'].contains(uri.host))) ||
      uri.host.isEmpty ||
      uri.userInfo.isNotEmpty ||
      uri.hasQuery ||
      uri.hasFragment ||
      (uri.path.isNotEmpty && uri.path != '/')) {
    throw const JournalProblem(JournalMessage.invalidOrigin);
  }
  return uri.origin;
}

class JournalApi {
  final String origin;
  String cookie;
  final http.Client client;
  final String Function() _language;
  JournalApi(
    this.origin,
    this.cookie, {
    http.Client? client,
    String Function()? language,
  }) : client = client ?? http.Client(),
       _language = language ?? _defaultLanguage;

  static String _defaultLanguage() => 'en';

  String get languageCode => _language() == 'zh' ? 'zh' : 'en';

  Uri mediaUri(String path) {
    final uri = Uri.parse(origin).resolve(path);
    if (uri.origin != origin ||
        !(uri.path.startsWith('${prefix}media/') ||
            RegExp('^${prefix}trash/[0-9]+/media/[0-9]+\$')
                .hasMatch(uri.path))) {
      throw const JournalProblem(JournalMessage.invalidMediaUri);
    }
    return uri.replace(
      queryParameters: {
        ...uri.queryParameters,
        if (uri.queryParameters.containsKey('v'))
          'revision': uri.queryParameters['v']!,
      },
    );
  }

  Future<http.StreamedResponse> send(
    http.BaseRequest request,
    Duration timeout,
  ) async {
    request.followRedirects = false;
    request.headers['x-journal'] = '1';
    request.headers['accept-language'] = languageCode;
    if (cookie.isNotEmpty) request.headers['cookie'] = cookie;
    final response = await client.send(request).timeout(timeout);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final body = await response.stream.bytesToString().timeout(timeout);
      String? message;
      try {
        final data = jsonDecode(body);
        if (data is Map && data['error'] is String) message = data['error'];
      } on FormatException {
        /* HTML from proxy */
      }
      throw ApiError(
        response.statusCode,
        message ?? '',
        language: response.headers['content-language']
            ?.split('-')
            .first
            .toLowerCase(),
      );
    }
    return response;
  }

  Future<dynamic> json(String path, [Object? body]) async {
    final r = http.Request(
      body == null ? 'GET' : 'POST',
      Uri.parse('$origin$prefix$path'),
    );
    if (body != null) {
      r.headers['content-type'] = 'application/json';
      r.body = jsonEncode(body);
    }
    const timeout = Duration(seconds: 20);
    final response = await send(r, timeout);
    if (path == 'login') {
      final value = response.headers['set-cookie']?.split(';').first;
      if (value == null || !value.startsWith('calendar_journal=')) {
        throw const JournalProblem(JournalMessage.noSession);
      }
      cookie = value;
    }
    final text = await response.stream.bytesToString().timeout(timeout);
    if (text.isEmpty) return null;
    final result = jsonDecode(text);
    if (path == 'sync/read') return maps(result).map(serverEntry).toList();
    if (path.startsWith('entries/')) return serverEntry(result as Json);
    return result;
  }

  Future<int?> trashEntry(
    String account,
    int? id,
    int? rev,
    String writer,
    int deletedAt,
  ) async {
    final result = await json('trash/move/$writer', {
      'account': account,
      'id': ?id,
      'rev': ?rev,
      'deletedAt': deletedAt,
    });
    return result['id'] as int?;
  }

  Future<Json> setStar(int id, int rev, bool starred) async {
    final request =
        http.Request('PATCH', Uri.parse('$origin${prefix}entries/$id'))
          ..headers['content-type'] = 'application/json'
          ..body = jsonEncode({'rev': rev, 'star': starred});
    const timeout = Duration(seconds: 20);
    final response = await send(request, timeout);
    await response.stream.drain<void>().timeout(timeout);
    return await json('entries/$id') as Json;
  }

  Future<Json> write(Json doc, String token) async {
    final media = maps(doc['media']);
    final uploads = media.where((m) => m['local'] != null).toList();
    final req = http.MultipartRequest(
      'POST',
      Uri.parse('$origin${prefix}entries'),
    );
    req.fields['payload'] = jsonEncode({
      for (final k in [
        'id',
        'rev',
        'book',
        'date',
        'zone',
        'text',
        'tags',
        'location',
      ])
        if (doc.containsKey(k)) k: doc[k],
      'autosave': {
        'writer': token,
        'seq': 1,
        'replay': true,
        'account': doc['account'],
      },
      'keep': media
          .where((m) => m['local'] == null)
          .map((m) => m['identifier'])
          .toList(),
      'uploadIds': uploads.map((m) => m['identifier']).toList(),
    });
    for (final m in uploads) {
      req.files.add(
        await http.MultipartFile.fromPath(
          'media',
          m['local'],
          filename: m['name'],
        ),
      );
    }
    final response = await send(req, const Duration(minutes: 4));
    return jsonDecode(
      await response.stream.bytesToString().timeout(
        const Duration(seconds: 30),
      ),
    ) as Json;
  }

  Future<void> download(String path, File target) async {
    final req = http.Request('GET', mediaUri(path));
    final r = await send(req, const Duration(seconds: 20));
    final tmp = File('${target.path}.part');
    try {
      await r.stream.timeout(const Duration(seconds: 45)).pipe(tmp.openWrite());
      await tmp.rename(target.path);
    } finally {
      if (await tmp.exists()) await tmp.delete();
    }
  }
}
