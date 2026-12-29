<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class PlaybackTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['services.tmdb.token' => 'private-test-token']);
        Cache::flush();
        Http::preventStrayRequests();
    }

    public function test_intro_status_is_cached_per_episode_and_distinguishes_missing_from_no_intro(): void
    {
        $series = ['imdb_id' => 'tt4574334'];
        Http::fake([
            'api.themoviedb.org/3/tv/66732/external_ids' => Http::response($series),
            'api.introdb.app/segments*' => Http::sequence()
                ->push($series + ['season' => 1, 'episode' => 2, 'intro' => ['start_sec' => 274.5, 'end_sec' => 324]])
                ->push($series + ['season' => 1, 'episode' => 3, 'intro' => null, 'no_intro' => false])
                ->push($series + ['season' => 1, 'episode' => 4, 'intro' => null, 'no_intro' => true])
                ->push($series + ['season' => 1, 'episode' => 2, 'intro' => null])
                ->push([], 503),
        ]);
        $base = '/playback/tv/66732/season/1/episode/';
        $this->getJson($base.'2/intro')->assertExactJson(['status' => 'timed', 'start' => 274.5, 'end' => 324]);
        $this->getJson($base.'2/intro')->assertOk();
        $this->getJson($base.'3/intro')->assertExactJson(['status' => 'missing']);
        $this->getJson($base.'4/intro')->assertExactJson(['status' => 'none']);
        $this->getJson($base.'5/intro')->assertStatus(503)->assertJsonPath('status', 'unknown');
        $this->getJson($base.'5/intro')->assertStatus(503);
        $this->getJson($base.'5001/intro')->assertNotFound();
        Http::assertSentCount(6);
        Http::assertSent(fn (Request $request): bool => str_starts_with($request->url(), 'https://api.introdb.app/segments?')
            && ! $request->hasHeader('Authorization') && $request['imdb_id'] === 'tt4574334'
            && (int) $request['season'] === 1 && (int) $request['episode'] === 2);
    }

    public function test_tmdb_movies_need_no_external_lookup_and_never_expose_credentials(): void
    {
        $this->getJson('/playback/movie:42')->assertOk()->assertJsonPath('type', 'movie')
            ->assertJsonPath('id', '42')->assertDontSee('private-test-token');
        $this->getJson('/playback/movie:0')->assertNotFound();
        $this->getJson('/playback/untrusted:42')->assertNotFound();
        Http::assertNothingSent();
    }

    public function test_loading_discover_genres_does_not_consume_the_playback_request_limit(): void
    {
        Http::fake(['*' => Http::response(['results' => [], 'total_pages' => 1])]);
        for ($request = 0; $request < 35; $request++) {
            $this->getJson('/catalog?type=movie')->assertOk();
        }
        for ($request = 0; $request < 30; $request++) {
            $this->getJson('/playback/movie:969681')->assertOk()->assertJsonPath('id', '969681');
        }
        $this->getJson('/playback/movie:969681')->assertStatus(429);
        $this->getJson('/catalog?type=movie')->assertOk();
    }

    public function test_legacy_saved_series_match_via_tmdb_without_calling_tvmaze(): void
    {
        $this->putJson('/profiles/alex', ['name' => 'Alex', 'avatar' => 'moon', 'pin' => '4567', 'pin_confirmation' => '4567']);
        $this->postJson('/profiles/alex/login', ['pin' => '4567'])->assertOk();
        $this->putJson('/profiles/alex/watchlist/tvmaze:42', ['title' => 'A series', 'year' => '2023',
            'type' => 'Series', 'genre' => 'Drama', 'genres' => [], 'rating' => '—', 'image' => null, 'description' => 'A series.'])->assertOk();
        Http::fake([
            'api.themoviedb.org/3/search/tv*' => Http::response(['results' => [['id' => 99, 'name' => 'A series', 'first_air_date' => '2023-01-01']]]),
            'api.themoviedb.org/3/tv/99' => Http::response(['seasons' => [
                ['season_number' => 0, 'episode_count' => 0, 'name' => 'Specials'],
                ['season_number' => 1, 'episode_count' => 10, 'name' => 'Season 1'],
            ]]),
        ]);
        $this->getJson('/playback/tvmaze:42')->assertOk()->assertJsonPath('type', 'tv')->assertJsonPath('id', '99')
            ->assertJsonCount(1, 'seasons')->assertJsonPath('seasons.0.episodes', 10)->assertDontSee('private-test-token');
        $this->getJson('/playback/tvmaze:42')->assertOk();
        Http::assertSentCount(2);
        $this->getJson('/playback/tv:99')->assertOk()->assertJsonPath('id', '99');
        Http::assertSentCount(2);
    }

    public function test_anime_series_matches_a_reversed_subtitle_without_confusing_related_shows(): void
    {
        $name = 'Is It Wrong to Try to Pick Up Girls in a Dungeon? On the Side';
        $entry = ['startDate' => ['year' => 2017, 'month' => 4, 'day' => 15], 'episodes' => 12];
        Http::fake([
            'api.themoviedb.org/3/tv/70590' => Http::response([
                'name' => $name.': Sword Oratoria', 'original_language' => 'ja', 'genres' => [['id' => 16]],
            ]),
            'api.themoviedb.org/3/tv/70590/season/1' => Http::response(['episodes' => [
                ['episode_number' => 1, 'air_date' => '2017-04-15'],
                ['episode_number' => 12, 'air_date' => '2017-07-01'],
            ]]),
            'graphql.anilist.co' => Http::response(['data' => ['Page' => ['media' => [
                ['id' => 1, 'title' => ['english' => $name]] + $entry,
                ['id' => 2, 'title' => ['english' => 'Another story: '.$name]] + $entry,
                ['id' => 21676, 'title' => ['english' => 'Sword Oratoria: Is it Wrong to Try to Pick Up Girls in a Dungeon? On the Side']] + $entry,
            ]]]]),
        ]);

        foreach ([1, 12] as $episode) {
            $this->getJson('/playback/anime/tv/70590/1/'.$episode)->assertOk()->assertExactJson(['id' => 21676, 'episode' => $episode]);
        }
    }

    public function test_anime_episode_mapping_resets_at_a_split_season_and_reuses_metadata(): void
    {
        Http::fake([
            'api.themoviedb.org/3/tv/42' => Http::response([
                'name' => 'Orbit', 'original_language' => 'ja', 'genres' => [['id' => 16]],
                'seasons' => [['season_number' => 2, 'episode_count' => 24]],
            ]),
            'api.themoviedb.org/3/tv/42/season/2' => Http::response(['episodes' => [
                ['episode_number' => 1, 'air_date' => '2024-01-05'],
                ['episode_number' => 13, 'air_date' => '2024-07-05'],
                ['episode_number' => 14, 'air_date' => '2024-07-12'],
            ]]),
            'graphql.anilist.co' => Http::response(['data' => ['Page' => ['media' => [
                ['id' => 75, 'title' => ['english' => 'Orbit 2'], 'startDate' => ['year' => 2024, 'month' => 1, 'day' => 5], 'episodes' => 12],
                ['id' => 89, 'title' => ['english' => 'Orbit 2 Part 2'], 'startDate' => ['year' => 2024, 'month' => 7, 'day' => 6], 'episodes' => 12],
            ]]]]),
        ]);

        $this->getJson('/playback/tv:42')->assertOk()->assertJsonPath('anime', true);
        $this->getJson('/playback/tv/42/season/2')->assertOk();
        $this->getJson('/playback/anime/tv/42/2/14')->assertExactJson(['id' => 89, 'episode' => 2]);
        $this->getJson('/playback/anime/tv/42/2/1')->assertExactJson(['id' => 75, 'episode' => 1]);
        $this->getJson('/playback/anime/tv/42/2/20')->assertStatus(503);
        Http::assertSentCount(3);
    }

    public function test_continuous_anime_numbering_excludes_tmdb_specials(): void
    {
        Http::fake([
            'api.themoviedb.org/3/tv/42' => Http::response([
                'name' => 'Orbit', 'original_language' => 'ja', 'genres' => [['id' => 16]],
                'first_air_date' => '2023-01-01',
                'seasons' => [['season_number' => 0, 'episode_count' => 3], ['season_number' => 1, 'episode_count' => 24]],
            ]),
            'api.themoviedb.org/3/tv/42/season/2' => Http::response(['episodes' => [
                ['episode_number' => 1, 'air_date' => '2024-01-05'],
            ]]),
            'graphql.anilist.co' => Http::response(['data' => ['Page' => ['media' => [
                ['id' => 75, 'title' => ['english' => 'Orbit'], 'startDate' => ['year' => 2023, 'month' => 1, 'day' => 1], 'episodes' => 50],
            ]]]]),
        ]);
        $this->getJson('/playback/anime/tv/42/2/1')->assertExactJson(['id' => 75, 'episode' => 25]);
    }

    public function test_anime_movies_require_one_matching_premiere(): void
    {
        $movie = ['title' => 'Orbit', 'original_language' => 'ja', 'genres' => [['id' => 16]], 'release_date' => '2024-01-05'];
        $entry = ['title' => ['english' => 'Orbit'], 'startDate' => ['year' => 2024, 'month' => 1, 'day' => 5]];
        Http::fake([
            'api.themoviedb.org/3/movie/42' => Http::response($movie),
            'graphql.anilist.co' => Http::sequence()
                ->push(['data' => ['Page' => ['media' => [['id' => 75] + $entry]]]])
                ->push(['data' => ['Page' => ['media' => [['id' => 75] + $entry, ['id' => 99] + $entry]]]]),
        ]);
        $this->getJson('/playback/anime/movie/42/1/1')->assertExactJson(['id' => 75, 'episode' => 1]);
        Cache::flush();
        $this->getJson('/playback/anime/movie/42/1/1')->assertStatus(503);
        $this->getJson('/playback/anime/movie/42/1/2')->assertNotFound();
    }

    public function test_saved_wikipedia_movies_match_without_the_imported_catalog_table(): void
    {
        $id = 'wiki:'.str_repeat('a', 24);
        $this->assertFalse(Schema::hasTable('catalog_movies'));
        $this->putJson('/profiles/alex', ['name' => 'Alex', 'avatar' => 'moon', 'pin' => '4567', 'pin_confirmation' => '4567'])->assertCreated();
        $this->postJson('/profiles/alex/login', ['pin' => '4567'])->assertOk();
        $this->putJson('/profiles/alex/watchlist/'.$id, ['title' => 'A Film', 'year' => '2023',
            'type' => 'Movies', 'genre' => 'Drama', 'genres' => [], 'rating' => '—', 'image' => null, 'description' => 'A film.'])->assertOk();
        Http::fake(['*' => Http::sequence()->push(['results' => [
            ['id' => 42, 'title' => 'A Film', 'release_date' => '2023-01-01'],
            ['id' => 43, 'title' => 'A Film', 'release_date' => '2022-01-01'],
        ]])->push(['results' => []])]);
        $this->getJson('/playback/'.$id)->assertOk()->assertJsonPath('id', '42');
        Cache::flush();
        $this->getJson('/playback/'.$id)->assertStatus(503);
        $this->getJson('/profiles/alex/watchlist')->assertJsonCount(1, 'titles')->assertJsonPath('titles.0.title', 'A Film');
        $this->getJson('/playback/wiki:'.str_repeat('b', 24))->assertStatus(503);
    }

    public function test_provider_failures_and_missing_credentials_are_sanitized(): void
    {
        Http::fake(['*' => Http::response(['error' => 'private-test-token'], 500)]);
        $this->getJson('/playback/tv:42')->assertStatus(503)->assertDontSee('private-test-token');
        config(['services.tmdb.token' => null]);
        $this->getJson('/playback/tvmaze:42')->assertStatus(503);
        $this->getJson('/playback/movie:42')->assertOk();
    }

    public function test_season_episodes_distinguish_released_future_and_unknown_dates(): void
    {
        $this->travelTo(now('UTC')->setDate(2026, 11, 2)->startOfDay());
        Http::fake(['api.themoviedb.org/3/tv/42/season/1' => Http::response(['episodes' => [
            ['episode_number' => 1, 'name' => 'Pilot', 'air_date' => '2026-10-26', 'overview' => 'The story begins.'],
            ['episode_number' => 2, 'name' => 'Today', 'air_date' => '2026-11-02', 'overview' => 'The story continues.'],
            ['episode_number' => 3, 'name' => 'Next', 'air_date' => '2026-11-03', 'overview' => 'The next chapter.'],
            ['episode_number' => 4, 'name' => 'Unknown', 'air_date' => null],
            ['episode_number' => 5, 'air_date' => '2026-99-01'],
            ['episode_number' => 6, 'air_date' => '2026-10-26', 'overview' => '   '],
            ['episode_number' => 7, 'air_date' => '2026-10-26'],
            ['episode_number' => -1, 'name' => 'Invalid'],
        ]])]);
        $this->getJson('/playback/tv/42/season/1')->assertOk()->assertJsonCount(7, 'episodes')
            ->assertJsonPath('released_count', 2)->assertJsonPath('episodes.0.released', true)
            ->assertJsonPath('episodes.1.released', true)->assertJsonPath('episodes.2.released', false)
            ->assertJsonPath('episodes.3.air_date', null)->assertJsonPath('episodes.4.released', false)
            ->assertJsonPath('episodes.5.released', false)->assertJsonPath('episodes.6.released', false)
            ->assertDontSee('private-test-token');
        $this->travelTo(now('UTC')->addDay());
        $this->getJson('/playback/tv/42/season/1')->assertOk()->assertJsonPath('released_count', 3);
        $this->travelBack();
    }

    public function test_season_metadata_is_cached_and_invalid_requests_and_provider_failures_are_safe(): void
    {
        $failing = false;
        Http::fake(function () use (&$failing) {
            return $failing ? Http::response(['error' => 'private-test-token'], 500) : Http::response(['episodes' => []]);
        });
        $this->getJson('/playback/tv/42/season/0')->assertOk()->assertJsonPath('released_count', 0);
        $this->getJson('/playback/tv/42/season/0')->assertOk();
        Http::assertSentCount(1);
        $this->getJson('/playback/tv/42/season/1001')->assertNotFound();
        $this->getJson('/playback/tv/42/season/-1')->assertNotFound();
        $failing = true;
        $this->getJson('/playback/tv/99/season/1')->assertStatus(503)->assertDontSee('private-test-token');
        config(['services.tmdb.token' => null]);
        $this->getJson('/playback/tv/42/season/0')->assertStatus(503);
    }

    public function test_large_season_cache_strips_unused_crew_and_guest_stars(): void
    {
        $heavyCrew = array_fill(0, 40, ['name' => str_repeat('Crew Member ', 10), 'job' => 'Animator']);
        $episodes = [];
        for ($i = 1; $i <= 60; $i++) {
            $episodes[] = [
                'episode_number' => $i,
                'name' => "Episode {$i}",
                'air_date' => '2026-01-01',
                'overview' => str_repeat('Long episode synopsis text. ', 20),
                'crew' => $heavyCrew,
                'guest_stars' => $heavyCrew,
            ];
        }
        Http::fake(['api.themoviedb.org/3/tv/95479/season/1' => Http::response(['episodes' => $episodes])]);

        $this->getJson('/playback/tv/95479/season/1')
            ->assertOk()
            ->assertJsonCount(60, 'episodes')
            ->assertJsonPath('released_count', 60);

        $cached = Cache::get('playback.episodes.v2.'.hash('sha256', '95479:1'.config('services.tmdb.token')));
        $this->assertIsArray($cached);
        $this->assertArrayNotHasKey('crew', $cached['episodes'][0]);
        $this->assertArrayNotHasKey('guest_stars', $cached['episodes'][0]);
        $this->assertLessThan(15000, strlen(serialize($cached)));
    }
}
