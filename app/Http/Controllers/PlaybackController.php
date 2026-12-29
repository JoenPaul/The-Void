<?php

namespace App\Http\Controllers;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use UnexpectedValueException;

class PlaybackController extends Controller
{
    public function anime(string $type, string $id, string $season, string $episode): JsonResponse
    {
        $movie = $type === 'movie';
        abort_if((int) $season > 1000 || (int) $episode > 5000 || ($movie && ($season !== '1' || $episode !== '1')), 404);
        $token = trim((string) config('services.tmdb.token'));
        try {
            $title = $this->titleDetails($type, $id, $token);
            if (! $this->isAnime($title)) {
                throw new UnexpectedValueException;
            }
            $dates = [1 => $title['release_date'] ?? null];
            if (! $movie) {
                $dates = array_column($this->seasonDetails($id, $season, $token)['episodes'] ?? [], 'air_date', 'episode_number');
            }
            if (empty($dates[(int) $episode])) {
                throw new UnexpectedValueException;
            }
            ksort($dates);
            $premieres = [];
            foreach ($dates as $number => $date) {
                if ($date && $number <= (int) $episode) {
                    $premieres[$date] ??= $number;
                }
            }
            if (! $movie && (int) $season > 1 && ! empty($title['first_air_date'])) {
                $previousEpisodes = 0;
                foreach ($title['seasons'] ?? [] as $part) {
                    if ($part['season_number'] > 0 && $part['season_number'] < (int) $season) {
                        $previousEpisodes += $part['episode_count'];
                    }
                }
                if ($previousEpisodes > 0) {
                    $premieres[$title['first_air_date']] ??= 1 - $previousEpisodes;
                }
            }
            $matches = [];
            $names = [$title[$movie ? 'title' : 'name'] ?? '', $title[$movie ? 'original_title' : 'original_name'] ?? ''];
            foreach (array_unique(array_filter($names)) as $name) {
                foreach ($this->animeCandidates($name, $movie) as $entry) {
                    $start = $entry['startDate'] ?? [];
                    if (empty($start['year']) || empty($start['month']) || empty($start['day']) || empty($entry['id'])
                        || ! $this->matchesAnimeTitle($names, $entry['title'] ?? [], $movie)) {
                        continue;
                    }
                    $premiere = sprintf('%04d-%02d-%02d', $start['year'], $start['month'], $start['day']);
                    foreach ([0, -1, 1, -2, 2] as $days) {
                        $date = date('Y-m-d', strtotime($premiere.' '.$days.' days'));
                        if (! isset($premieres[$date])) {
                            continue;
                        }
                        $number = $premieres[$date];
                        $offset = (int) $episode - $number + 1;
                        if ($offset <= ($entry['episodes'] ?? 5000) && ($number > 0 || ! empty($entry['episodes']) || ($entry['status'] ?? '') === 'RELEASING')) {
                            $matches[$entry['id']] = ['id' => $entry['id'], 'episode' => $offset, 'start' => $number];
                        }
                        break;
                    }
                }
                if ($matches) {
                    break;
                }
            }
            if (! $matches) {
                throw new UnexpectedValueException;
            }
            $latest = max(array_column($matches, 'start'));
            $matches = array_values(array_filter($matches, fn (array $item): bool => $item['start'] === $latest));
            if (count($matches) !== 1) {
                throw new UnexpectedValueException;
            }

            return response()->json(['id' => $matches[0]['id'], 'episode' => $matches[0]['episode']]);
        } catch (ConnectionException|RequestException|UnexpectedValueException) {
            return response()->json(['message' => 'Anime playback unavailable.'], 503);
        }
    }

    /**
     * @param  list<string>  $names
     * @param  array<string,?string>  $titles
     */
    private function matchesAnimeTitle(array $names, array $titles, bool $movie): bool
    {
        foreach (array_filter($names) as $name) {
            $name = mb_strtolower($name);
            $parts = preg_split('/\s*[:：]\s*/u', $name, 2, PREG_SPLIT_NO_EMPTY);
            foreach (array_filter($titles) as $title) {
                $title = mb_strtolower($title);
                if ($title === $name || (! $movie && str_starts_with($title, $name))) {
                    return true;
                }
                if (! $movie && count($parts) === 2
                    && preg_split('/\s*[:：]\s*/u', $title, 2) === array_reverse($parts)) {
                    return true;
                }
            }
        }

        return false;
    }

    /** @return list<array{id:int,title:array<string,?string>,startDate:array<string,?int>,episodes:?int,status:string}> */
    private function animeCandidates(string $name, bool $movie): array
    {
        return Cache::remember('anime.v1.'.hash('sha256', $name.':'.(int) $movie), 86400, function () use ($name, $movie): array {
            $response = Http::acceptJson()->withOptions(['verify' => config('services.catalog.ca_bundle')])
                ->connectTimeout(3)->timeout(8)->post('https://graphql.anilist.co', [
                    'query' => 'query ($name: String!, $formats: [MediaFormat]) {
                        Page(perPage: 50) { media(search: $name, type: ANIME, format_in: $formats, isAdult: false) {
                            id title { native english romaji } startDate { year month day } episodes status
                        } }
                    }',
                    'variables' => ['name' => $name, 'formats' => $movie ? ['MOVIE'] : ['TV', 'TV_SHORT', 'ONA', 'OVA', 'SPECIAL']],
                ])->throw()->json('data.Page.media');
            if (! is_array($response)) {
                throw new UnexpectedValueException;
            }

            return $response;
        });
    }

    /** @param array<string,mixed> $title */
    private function isAnime(array $title): bool
    {
        return ($title['original_language'] ?? null) === 'ja' && in_array(16, array_column($title['genres'] ?? [], 'id'), true);
    }

    /** @return array<string,mixed> */
    private function titleDetails(string $type, string $id, string $token): array
    {
        return Cache::remember('playback.title.'.hash('sha256', $type.':'.$id.$token), 3600,
            fn (): array => $this->tmdb($type.'/'.$id, $token));
    }

    /** @return array{episodes:list<array{episode_number:mixed,name:?string,air_date:?string,overview:string}>} */
    private function seasonDetails(string $series, string $season, string $token): array
    {
        return Cache::remember('playback.episodes.v2.'.hash('sha256', $series.':'.$season.$token), 300, function () use ($series, $season, $token): array {
            $data = $this->tmdb('tv/'.$series.'/season/'.$season, $token);
            if (! is_array($data['episodes'] ?? null) || ! array_is_list($data['episodes'])) {
                throw new UnexpectedValueException('Missing episodes.');
            }

            return [
                'episodes' => array_values(array_map(static function (mixed $episode): array {
                    if (! is_array($episode)) {
                        return [
                            'episode_number' => null,
                            'name' => null,
                            'air_date' => null,
                            'overview' => '',
                        ];
                    }

                    return [
                        'episode_number' => $episode['episode_number'] ?? null,
                        'name' => is_string($episode['name'] ?? null) ? $episode['name'] : null,
                        'air_date' => is_string($episode['air_date'] ?? null) ? $episode['air_date'] : null,
                        'overview' => is_string($episode['overview'] ?? null) && trim($episode['overview']) !== '' ? '1' : '',
                    ];
                }, $data['episodes'])),
            ];
        });
    }

    public function intro(string $series, string $season, string $episode): JsonResponse
    {
        abort_if((int) $season > 1000 || (int) $episode > 5000, 404);
        $token = trim((string) config('services.tmdb.token'));
        if ($token === '') {
            return response()->json(['status' => 'unknown'], 503);
        }

        try {
            $imdb = Cache::remember('playback.imdb.v1.'.$series, 86400, function () use ($series, $token): string {
                $ids = $this->tmdb('tv/'.$series.'/external_ids', $token);
                if (! array_key_exists('imdb_id', $ids)) {
                    throw new UnexpectedValueException('Missing external IDs.');
                }

                return $ids['imdb_id'] ?? '';
            });
            if ($imdb === '' || $season === '0') {
                return response()->json(['status' => 'missing']);
            }
            if (! preg_match('/^tt[0-9]+$/', $imdb)) {
                throw new UnexpectedValueException('Invalid IMDb ID.');
            }
            $metadata = Cache::remember("playback.intro.v2.{$imdb}.{$season}.{$episode}", 3600, function () use ($imdb, $season, $episode): array {
                $data = Http::acceptJson()->withOptions(['verify' => config('services.catalog.ca_bundle')])
                    ->connectTimeout(2)->timeout(4)->get('https://api.introdb.app/segments', [
                        'imdb_id' => $imdb, 'season' => $season, 'episode' => $episode,
                    ])->throw()->json();
                if (($data['imdb_id'] ?? null) !== $imdb || ($data['season'] ?? null) !== (int) $season
                    || ($data['episode'] ?? null) !== (int) $episode || ! array_key_exists('intro', $data)) {
                    throw new UnexpectedValueException('Invalid episode metadata.');
                }
                if (($data['no_intro'] ?? false) === true) {
                    return ['status' => 'none'];
                }
                if ($data['intro'] === null) {
                    return ['status' => 'missing'];
                }

                $start = $data['intro']['start_sec'] ?? null;
                $end = $data['intro']['end_sec'] ?? null;
                if (! is_numeric($start) || ! is_numeric($end) || $start < 0 || $end <= $start || $end >= 604800) {
                    throw new UnexpectedValueException('Invalid intro times.');
                }

                return ['status' => 'timed', 'start' => (float) $start, 'end' => (float) $end];
            });

            return response()->json($metadata);
        } catch (ConnectionException|RequestException|UnexpectedValueException) {
            return response()->json(['status' => 'unknown'], 503);
        }
    }

    public function episodes(string $series, string $season): JsonResponse
    {
        abort_if((int) $season > 1000, 404);
        $token = trim((string) config('services.tmdb.token'));
        if ($token === '') {
            return response()->json(['message' => 'Episode information is temporarily unavailable.'], 503);
        }
        try {
            $data = $this->seasonDetails($series, $season, $token);
            if (! is_array($data['episodes'] ?? null) || ! array_is_list($data['episodes'])) {
                throw new UnexpectedValueException('Missing episodes.');
            }
            $today = now('UTC')->toDateString();
            $episodes = [];
            foreach ($data['episodes'] as $episode) {
                if (! is_array($episode) || ! is_int($episode['episode_number'] ?? null)
                    || $episode['episode_number'] < 1 || $episode['episode_number'] > 5000) {
                    continue;
                }
                $date = $episode['air_date'] ?? null;
                $hasDate = is_string($date) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)
                    && checkdate((int) substr($date, 5, 2), (int) substr($date, 8, 2), (int) substr($date, 0, 4));
                $episodes[$episode['episode_number']] = [
                    'number' => $episode['episode_number'], 'name' => ($episode['name'] ?? '') ?: 'Episode '.$episode['episode_number'],
                    'air_date' => $hasDate ? $date : null, 'released' => $hasDate && $date <= $today
                        && is_string($episode['overview'] ?? null) && trim($episode['overview']) !== '',
                ];
            }
            ksort($episodes);

            return response()->json(['season' => (int) $season, 'episodes' => array_values($episodes),
                'released_count' => count(array_filter($episodes, fn (array $episode): bool => $episode['released']))]);
        } catch (ConnectionException|RequestException|UnexpectedValueException $exception) {
            return response()->json(['message' => 'Episode information is temporarily unavailable.'], 503);
        }
    }

    public function __invoke(string $title): JsonResponse
    {
        [$provider, $id] = explode(':', $title, 2);
        if ($provider === 'movie') {
            return response()->json(['type' => 'movie', 'id' => $id, 'seasons' => []]);
        }
        $token = trim((string) config('services.tmdb.token'));
        if ($token === '') {
            return response()->json(['message' => 'Playback matching is temporarily unavailable.'], 503);
        }
        try {
            $data = Cache::remember('playback.v4.'.hash('sha256', $title.$token), 3600, function () use ($provider, $id, $token): array {
                if ($provider === 'wiki') {
                    $snapshot = DB::table('watchlist_entries')->where('title_key', 'wiki:'.$id)->value('details');
                    $movie = $snapshot ? json_decode($snapshot, true) : null;
                    if (! is_array($movie) || empty($movie['title']) || empty($movie['year'])) {
                        throw new UnexpectedValueException('No saved movie metadata.');
                    }
                    $matches = $this->tmdb('search/movie', $token, ['query' => $movie['title'], 'year' => $movie['year'], 'include_adult' => 'false']);
                    $matches = array_values(array_filter($matches['results'] ?? [], fn (array $item): bool => mb_strtolower($item['title'] ?? '') === mb_strtolower($movie['title'])
                        && substr($item['release_date'] ?? '', 0, 4) === (string) $movie['year'] && ! ($item['adult'] ?? false)));
                    if (count($matches) !== 1 || empty($matches[0]['id'])) {
                        throw new UnexpectedValueException('No unambiguous movie match.');
                    }

                    return ['type' => 'movie', 'id' => (string) $matches[0]['id'], 'seasons' => [],
                        'anime' => ($matches[0]['original_language'] ?? null) === 'ja' && in_array(16, $matches[0]['genre_ids'] ?? [], true)];
                }
                if ($provider === 'tvmaze') {
                    $snapshot = DB::table('watchlist_entries')->where('title_key', 'tvmaze:'.$id)->value('details');
                    $saved = $snapshot ? json_decode($snapshot, true) : null;
                    if (! is_array($saved) || empty($saved['title'])) {
                        throw new UnexpectedValueException('No saved series metadata.');
                    }
                    $match = $this->tmdb('search/tv', $token, ['query' => $saved['title'], 'include_adult' => 'false']);
                    $matches = array_values(array_filter($match['results'] ?? [], fn (array $item): bool => mb_strtolower($item['name'] ?? '') === mb_strtolower($saved['title'])
                        && substr($item['first_air_date'] ?? '', 0, 4) === (string) $saved['year'] && ! ($item['adult'] ?? false)));
                    if (count($matches) !== 1 || empty($matches[0]['id'])) {
                        throw new UnexpectedValueException('No unambiguous series match.');
                    }
                    $id = (string) $matches[0]['id'];
                }
                $show = $this->titleDetails('tv', $id, $token);
                if (! is_array($show['seasons'] ?? null)) {
                    throw new UnexpectedValueException('Missing seasons.');
                }
                $seasons = [];
                foreach ($show['seasons'] as $season) {
                    if (isset($season['season_number'], $season['episode_count']) && $season['episode_count'] > 0) {
                        $seasons[] = ['number' => (int) $season['season_number'], 'name' => $season['name'] ?? 'Season '.$season['season_number'], 'episodes' => (int) $season['episode_count']];
                    }
                }
                if ($seasons === []) {
                    throw new UnexpectedValueException('No episodes.');
                }

                return ['type' => 'tv', 'id' => $id, 'seasons' => $seasons, 'anime' => $this->isAnime($show)];
            });

            return response()->json($data);
        } catch (ConnectionException|RequestException|UnexpectedValueException $exception) {
            return response()->json(['message' => 'We couldn’t match this title for playback. Please try again later.'], 503);
        }
    }

    /**
     * @param  array<string, mixed>  $parameters
     * @return array<string, mixed>
     */
    private function tmdb(string $path, string $token, array $parameters = []): array
    {
        $data = Http::acceptJson()->withToken($token)->withOptions(['verify' => config('services.catalog.ca_bundle')])
            ->connectTimeout(3)->timeout(10)->get('https://api.themoviedb.org/3/'.$path, $parameters)->throw()->json();
        if (! is_array($data)) {
            throw new UnexpectedValueException('Invalid metadata response.');
        }

        return $data;
    }
}
