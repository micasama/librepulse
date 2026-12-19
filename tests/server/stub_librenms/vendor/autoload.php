<?php
// Stand-in for LibreNMS (tests/server/test_api.py): just enough of Laravel for api.php. The cookie "stub_session"
// says who is signed in: "admin", "user", "disabled" (LibreNMS refuses: 403), anything else or none: nobody.
// micasama - GPL-3.0-or-later
namespace Illuminate\Contracts\Http {
    interface Kernel {}
}
namespace Illuminate\Http {
    class Request {
        public array $cookies;
        public string $uri;
        public ?object $who = null;
        public static function create($uri, $method, $params, $cookies, $files, $server): Request {
            $r = new Request();
            $r->cookies = $cookies;
            $r->uri = $uri;
            return $r;
        }
        public function user(): ?object { return $this->who; }
    }
}
namespace App\Facades {
    // the settings of LibreNMS: a custom logo (« title_image »), for « Back to LibreNMS »
    class LibrenmsConfig {
        public static function get(string $name, mixed $default = null): mixed {
            return $name === 'title_image' ? 'images/custom-logo.svg' : $default;
        }
    }
}
namespace StubLibreNMS {
    class User {
        public function __construct(public string $username, private bool $admin) {}
        public function hasRole(string $role): bool { return $role === 'admin' && $this->admin; }
    }
    class Headers {
        public function getCookies(): array { return ['laravel_session=renewed; path=/; httponly']; }
    }
    class Response {
        public Headers $headers;
        public function __construct(private int $status) { $this->headers = new Headers(); }
        public function getStatusCode(): int { return $this->status; }
    }
    class Kernel implements \Illuminate\Contracts\Http\Kernel {
        public function handle(\Illuminate\Http\Request $request): Response {
            $who = $request->cookies['stub_session'] ?? '';
            if ($request->uri !== '/ajax/search/devices') {
                return new Response(404);
            }
            if ($who === 'disabled') {
                return new Response(403);
            }
            if ($who === 'admin' || $who === 'user') {
                $request->who = new User("stub-$who", $who === 'admin');
                return new Response(200);
            }
            return new Response(401);
        }
        public function terminate($request, $response): void {}
    }
    class App {
        public function make(string $class): Kernel { return new Kernel(); }
    }
}
