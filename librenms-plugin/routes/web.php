<?php
// web.php - addresses of the LibrePulse page inside LibreNMS (PageController). The session of LibreNMS is read
// ("web" middleware); the API is protected like server/api.php: custom header and same origin, instead of the CSRF
// token of the LibreNMS forms. micasama - GPL-3.0-or-later
use Illuminate\Support\Facades\Route;
use LibrePulse\Plugin\PageController;

Route::middleware('web')->group(function (): void {
    Route::get('librepulse', PageController::class)->name('librepulse.page');
    Route::get('librepulse/index.html', PageController::class);
    Route::get('librepulse/data', PageController::class);   // data?document=<path> (Apache: see PageController)
    Route::get('librepulse/data/{document}', PageController::class)->where('document', '.*');
    Route::get('librepulse/backups/{file}', PageController::class);
    Route::any('librepulse/api', PageController::class)->withoutMiddleware([
        'Illuminate\Foundation\Http\Middleware\PreventRequestForgery',
        'Illuminate\Foundation\Http\Middleware\ValidateCsrfToken',
        'Illuminate\Foundation\Http\Middleware\VerifyCsrfToken',
        'App\Http\Middleware\VerifyCsrfToken',
    ]);
});
