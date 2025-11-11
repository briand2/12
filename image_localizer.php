<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'message' => '仅支持 POST 请求'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input) || !isset($input['images']) || !is_array($input['images'])) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => '请求参数格式错误'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$images = array_values(array_unique(array_filter($input['images'], static function ($url) {
    return is_string($url) && filter_var($url, FILTER_VALIDATE_URL);
})));

if (empty($images)) {
    echo json_encode([
        'success' => true,
        'mapping' => []
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$targetDir = __DIR__ . DIRECTORY_SEPARATOR . 'localized-images';
if (!is_dir($targetDir) && !mkdir($targetDir, 0775, true) && !is_dir($targetDir)) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => '无法创建本地图片目录'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$maxConcurrency = 5;
$maxRetries = 3;

$mh = curl_multi_init();
$queue = [];
$active = [];

foreach ($images as $url) {
    $queue[] = [
        'url' => $url,
        'attempts' => 0
    ];
}

$results = [];

while (!empty($queue) || !empty($active)) {
    while (count($active) < $maxConcurrency && !empty($queue)) {
        $task = array_shift($queue);
        $ch = curl_init($task['url']);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_SSL_VERIFYHOST => false,
            CURLOPT_USERAGENT => 'ContentFormatter/1.0 (+https://example.com)'
        ]);

        $id = (int) $ch;
        $task['handle'] = $ch;
        $active[$id] = $task;
        curl_multi_add_handle($mh, $ch);
    }

    do {
        $status = curl_multi_exec($mh, $running);
    } while ($status === CURLM_CALL_MULTI_PERFORM);

    if ($running) {
        curl_multi_select($mh, 1.0);
    }

    while ($info = curl_multi_info_read($mh)) {
        /** @var resource $ch */
        $ch = $info['handle'];
        $id = (int) $ch;
        if (!isset($active[$id])) {
            curl_multi_remove_handle($mh, $ch);
            curl_close($ch);
            continue;
        }

        $task = $active[$id];
        unset($active[$id]);

        $success = false;
        if ($info['result'] === CURLE_OK) {
            $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $contentType = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
            $body = curl_multi_getcontent($ch);
            if ($httpCode >= 200 && $httpCode < 300 && $body !== false && $body !== '') {
                $extension = guessExtension($task['url'], $contentType, $body);
                $filename = generateUniqueName($targetDir, $extension);
                $filePath = $targetDir . DIRECTORY_SEPARATOR . $filename;
                if (file_put_contents($filePath, $body) !== false) {
                    $results[$task['url']] = 'localized-images/' . $filename;
                    $success = true;
                }
            }
        }

        if (!$success) {
            $task['attempts']++;
            if ($task['attempts'] < $maxRetries) {
                $queue[] = $task;
            }
        }

        curl_multi_remove_handle($mh, $ch);
        curl_close($ch);
    }
}

curl_multi_close($mh);

$failed = array_values(array_diff($images, array_keys($results)));
if (!empty($failed)) {
    http_response_code(502);
    echo json_encode([
        'success' => false,
        'message' => '部分图片下载失败，请稍后重试。',
        'failed' => $failed,
        'mapping' => $results
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

echo json_encode([
    'success' => true,
    'mapping' => $results
], JSON_UNESCAPED_UNICODE);

function guessExtension(string $url, string $contentType, string $body): string
{
    $contentType = strtolower(trim(explode(';', $contentType)[0] ?? ''));
    $map = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/gif' => 'gif',
        'image/webp' => 'webp',
        'image/bmp' => 'bmp',
        'image/svg+xml' => 'svg'
    ];

    if ($contentType && isset($map[$contentType])) {
        return $map[$contentType];
    }

    $path = parse_url($url, PHP_URL_PATH);
    if (is_string($path)) {
        $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        if ($ext !== '' && preg_match('/^[a-z0-9]+$/', $ext)) {
            return $ext;
        }
    }

    $signature = substr($body, 0, 12);
    if (strpos($signature, "\x89PNG") === 0) {
        return 'png';
    }
    if (strncmp($signature, "\xFF\xD8", 2) === 0) {
        return 'jpg';
    }
    if (strncmp($signature, 'GIF8', 4) === 0) {
        return 'gif';
    }
    if (strncmp($signature, 'RIFF', 4) === 0 && substr($signature, 8, 4) === 'WEBP') {
        return 'webp';
    }

    return 'img';
}

function generateUniqueName(string $targetDir, string $extension): string
{
    do {
        $name = bin2hex(random_bytes(8));
        $filename = $name . '.' . $extension;
    } while (file_exists($targetDir . DIRECTORY_SEPARATOR . $filename));

    return $filename;
}
