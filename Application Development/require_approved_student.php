<?php
function requireApprovedStudentSession(mysqli $conn): int {
    $userId = (int)($_SESSION["user_id"] ?? 0);
    if ($userId <= 0) {
        http_response_code(401);
        echo json_encode(["success" => false, "message" => "Not signed in."]);
        exit;
    }

    $stmt = $conn->prepare("SELECT role, approval_status FROM users WHERE id = ? LIMIT 1");
    if (!$stmt) {
        http_response_code(500);
        echo json_encode(["success" => false, "message" => "Could not verify account access."]);
        exit;
    }
    $stmt->bind_param("i", $userId);
    $stmt->execute();
    $account = $stmt->get_result()->fetch_assoc();

    if (!$account || $account["role"] !== "student" || $account["approval_status"] !== "approved") {
        $_SESSION = [];
        if (ini_get("session.use_cookies")) {
            $cookie = session_get_cookie_params();
            setcookie(session_name(), "", [
                "expires" => time() - 42000,
                "path" => $cookie["path"],
                "domain" => $cookie["domain"],
                "secure" => $cookie["secure"],
                "httponly" => $cookie["httponly"],
                "samesite" => $cookie["samesite"] ?? "Lax"
            ]);
        }
        session_destroy();
        http_response_code(401);
        echo json_encode(["success" => false, "message" => "This account is not approved for access."]);
        exit;
    }

    return $userId;
}
