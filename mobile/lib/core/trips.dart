import 'dart:convert' show jsonDecode, jsonEncode, utf8;
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show compute;
import 'package:http/http.dart' as http;

import 'api.dart';
import 'problem.dart';

class Trip {
  Trip(Json data)
    : id = data['id'],
      title = data['title'],
      start = data['start'],
      end = data['end'],
      walking = data['walking'],
      vehicle = data['vehicle'],
      groups = data['groups'],
      revision = data['revision'],
      originals = maps(data['originals']) {
    if (!RegExp(r'^[a-f0-9]{24}$').hasMatch(id)) {
      throw const JournalProblem(JournalMessage.invalidTripId);
    }
  }
  final String id, title, start, end;
  final num walking, vehicle;
  final int groups, revision;
  final List<Json> originals;
  num get distance => walking + vehicle;
  bool matches(String query, String date) =>
      title.toLowerCase().contains(query.trim().toLowerCase()) &&
      (date.isEmpty ||
          (start.compareTo(date) <= 0 && end.compareTo(date) >= 0));
}

typedef SavedTrip = ({Trip trip, bool existing});

// Both exported map generations store their data as a JSON array. Keep the
// coordinates, never run the older embedded player or interpolate raw script.
Uint8List extractTripTracks(Uint8List page) {
  final text = utf8.decode(page);
  final marker = RegExp(r'<script>\s*const\s+tracks\s*=\s*').firstMatch(text);
  final end = marker == null ? -1 : text.indexOf(';', marker.end);
  if (marker == null || end < 0) {
    throw const JournalProblem(JournalMessage.unreadableTracks);
  }
  final tracks = jsonDecode(text.substring(marker.end, end));
  if (tracks is! List || tracks.isEmpty) {
    throw const JournalProblem(JournalMessage.emptyTracks);
  }
  return utf8.encode(jsonEncode(tracks).replaceAll('<', r'\u003c'));
}

extension TravelApi on JournalApi {
  Future<List<Trip>> trips() async =>
      maps(await json('trips')).map(Trip.new).toList();

  Future<SavedTrip> saveTrip({
    required Trip? trip,
    required String title,
    required Set<String> removed,
    required List<({String name, String path})> added,
  }) async {
    final path = trip == null ? 'trips' : 'trips/${trip.id}/edit';
    final request = http.MultipartRequest(
      'POST',
      Uri.parse('$origin$prefix$path'),
    );
    request.fields['title'] = title.trim();
    if (trip != null) request.fields['revision'] = trip.revision.toString();
    // Fastify expects one remove field per original, without a filename.
    for (final name in removed) {
      request.files.add(http.MultipartFile.fromString('remove', name));
    }
    for (final file in added) {
      request.files.add(
        await http.MultipartFile.fromPath(
          'files',
          file.path,
          filename: file.name,
        ),
      );
    }
    const timeout = Duration(minutes: 3);
    final response = await send(request, timeout);
    final result = jsonDecode(
      await response.stream.bytesToString().timeout(timeout),
    );
    return (trip: Trip(result['trip']), existing: result['existing'] as bool);
  }

  Future<Uint8List> tripView(Trip trip, {required bool map}) async {
    final path = map ? 'map' : 'preview';
    final uri = Uri.parse('$origin${prefix}trips/${trip.id}/$path').replace(
      queryParameters: {
        'v': trip.revision.toString(),
        if (map) 'lang': languageCode,
      },
    );
    const timeout = Duration(seconds: 45);
    final response = await send(http.Request('GET', uri), timeout);
    final type = response.headers['content-type']?.split(';').first;
    if (type != (map ? 'text/html' : 'image/svg+xml')) {
      await response.stream.drain<void>().timeout(timeout);
      throw const JournalProblem(JournalMessage.missingTripMap);
    }
    final data = await response.stream.toBytes().timeout(timeout);
    if (map) return compute(extractTripTracks, data);
    return data;
  }

  Stream<Uint8List> tripFile(
    Trip trip, {
    String? name,
    bool original = false,
  }) async* {
    final kind = original ? 'originals' : 'processed';
    final path = name == null ? 'archive' : 'file/$kind';
    final uri = Uri.parse('$origin${prefix}trips/${trip.id}/$path')
        .replace(queryParameters: name == null ? null : {'name': name});
    const timeout = Duration(seconds: 45);
    final response = await send(http.Request('GET', uri), timeout);
    await for (final bytes in response.stream.timeout(timeout)) {
      yield bytes is Uint8List ? bytes : Uint8List.fromList(bytes);
    }
  }
}
