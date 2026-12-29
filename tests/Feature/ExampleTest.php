<?php

namespace Tests\Feature;

// use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ExampleTest extends TestCase
{
    /**
     * A basic test example.
     */
    public function test_the_application_returns_a_successful_response(): void
    {
        $response = $this->get('/');

        $response->assertStatus(200)
            ->assertSee('id="retry-player"', false)
            ->assertSee('popover="manual"', false)
            ->assertSee('class="skip-link"', false)
            ->assertDontSee('Server Insights')
            ->assertDontSee('class="eyebrow"', false)
            ->assertDontSee('id="try-backup"', false)
            ->assertDontSee('id="server-insights"', false);
    }
}
