<?php
// Stand-in for LibreNMS (tests/server/test_api.py): just enough of Laravel for api.php. The cookie "stub_session"
// says who is signed in: "admin", "reader" (global read), "user", "disabled" (LibreNMS refuses: 403), anything else or none: nobody.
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
namespace Illuminate\Routing {
    class RouteCollection {
        public function getRoutes(): array { return []; }
        public function add(object $route): void {}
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
        public function __construct(public string $username, private string $role, public int $user_id = 0) {}
        public function hasRole(string $role): bool { return $role === $this->role; }
        public function can(string $ability): bool { return $ability === 'global-read' && $this->role !== 'user'; }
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
        public function bootstrap(): void {}
        public function handle(\Illuminate\Http\Request $request): Response {
            $who = $request->cookies['stub_session'] ?? '';
            if ((Router::$routes[$request->uri] ?? []) !== ['web', 'auth']) {
                return new Response(404);
            }
            if ($who === 'disabled') {
                return new Response(403);
            }
            if (in_array($who, ['admin', 'reader', 'user'], true)) {
                $request->who = new User("stub-$who", $who, ['admin' => 1, 'reader' => 2, 'user' => 3][$who]);
                return new Response(200);
            }
            return new Response(401);
        }
        public function terminate($request, $response): void {}
    }
    class Router {
        public static array $routes = [];
        private static object $collection;
        private array $middleware = [];
        public function getRoutes(): object { return self::$collection ??= new \Illuminate\Routing\RouteCollection(); }
        public function setRoutes(object $routes): void { self::$collection = $routes; }
        public function middleware(array $names): Router { $this->middleware = $names; return $this; }
        public function get(string $uri, callable $answer): void { self::$routes[$uri] = $this->middleware; }
    }
    class App {
        public function instance(string $name, object $value): void {}
        public function make(string $class): object { return $class === 'router' ? new Router() : new Kernel(); }
    }
}
