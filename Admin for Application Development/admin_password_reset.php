<?php
session_start();
header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
header("Pragma: no-cache");
header("Referrer-Policy: no-referrer");

$remoteAddress = $_SERVER["REMOTE_ADDR"] ?? "";
if (!in_array($remoteAddress, ["127.0.0.1", "::1"], true)) {
    http_response_code(403);
    exit("Password reset is available only from this computer.");
}

$keyFile = __DIR__ . "/admin_reset_key.php";
$keyConfig = is_file($keyFile) ? require $keyFile : null;
$submittedToken = (string)($_POST["token"] ?? $_GET["token"] ?? "");
$validToken = is_array($keyConfig)
    && isset($keyConfig["hash"], $keyConfig["expires"])
    && (int)$keyConfig["expires"] >= time()
    && $submittedToken !== ""
    && hash_equals((string)$keyConfig["hash"], hash("sha256", $submittedToken));

if (!$validToken) {
    http_response_code(403);
    exit("This one-time password reset link is invalid or expired.");
}

$dbPath = __DIR__ . "/../Application Development/db.php";
if (!is_file($dbPath)) {
    http_response_code(500);
    exit("Database configuration file not found.");
}
require_once $dbPath;
$adminResult = $conn->query("SELECT id, email FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
$admin = $adminResult ? $adminResult->fetch_assoc() : null;
if (!$admin) {
    http_response_code(404);
    exit("No admin account was found.");
}

$message = "";
if ($_SERVER["REQUEST_METHOD"] === "POST") {
    $password = (string)($_POST["password"] ?? "");
    $confirmPassword = (string)($_POST["confirm_password"] ?? "");
    if (strlen($password) < 8) {
        $message = "Choose a password with at least 8 characters.";
    } elseif ($password !== $confirmPassword) {
        $message = "The passwords do not match.";
    } else {
        $passwordHash = password_hash($password, PASSWORD_DEFAULT);
        $stmt = $conn->prepare("UPDATE users SET password_hash = ? WHERE id = ? AND role = 'admin'");
        if ($stmt) {
            $stmt->bind_param("si", $passwordHash, $admin["id"]);
            if ($stmt->execute() && $stmt->affected_rows === 1) {
                unlink($keyFile);
                $_SESSION = [];
                session_destroy();
                header("Location: AdminLogin.html?password_reset=1", true, 303);
                exit;
            }
        }
        $message = "The password could not be updated. Please try again.";
    }
}

function resetEscape(string $value): string { return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, "UTF-8"); }
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="referrer" content="no-referrer" />
  <title>Reset Admin Password — Ka-Groupo</title>
  <link rel="stylesheet" href="AdminLogin.css" />
  <style>
    .reset-box { width:min(440px, calc(100% - 32px)); margin:8vh auto; padding:32px; background:#fff; border-radius:18px; box-shadow:0 18px 55px #4c1d9518; }
    .reset-box h1 { margin:0 0 8px; color:#4c1d95; font-size:1.7rem; }
    .reset-box p { color:#6b5b7c; line-height:1.5; }
    .reset-box label { display:block; margin:18px 0 7px; color:#4b3b5a; font-weight:600; }
    .reset-box input { width:100%; box-sizing:border-box; padding:12px; border:1px solid #ded2f0; border-radius:9px; font:inherit; }
    .reset-box button { width:100%; margin-top:22px; padding:13px; border:0; border-radius:9px; color:#fff; background:#7c3aed; font:inherit; font-weight:700; cursor:pointer; }
    .reset-message { color:#a11 !important; }
  </style>
</head>
<body>
  <main class="reset-box">
    <h1>Reset admin password</h1>
    <p>Set a new password for <?= resetEscape($admin["email"]) ?>. Use at least 8 characters.</p>
    <?php if ($message !== ""): ?><p class="reset-message" role="alert"><?= resetEscape($message) ?></p><?php endif; ?>
    <form method="post" autocomplete="off">
      <input type="hidden" name="token" value="<?= resetEscape($submittedToken) ?>" />
      <label for="password">New password</label>
      <input id="password" name="password" type="password" minlength="8" autocomplete="new-password" required />
      <label for="confirm_password">Confirm new password</label>
      <input id="confirm_password" name="confirm_password" type="password" minlength="8" autocomplete="new-password" required />
      <button type="submit">Save new password</button>
    </form>
  </main>
</body>
</html>
