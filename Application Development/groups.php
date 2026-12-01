<?php
session_start();
header("Content-Type: application/json; charset=utf-8");
header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
require_once __DIR__ . "/db.php";
require_once __DIR__ . "/require_approved_student.php";
$userId = requireApprovedStudentSession($conn);
$method = $_SERVER["REQUEST_METHOD"] ?? "GET";
$input = json_decode(file_get_contents("php://input"), true);
$input = is_array($input) ? $input : [];

function groupsRespond(int $status, array $data): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function fetchUserGroups(mysqli $conn, int $userId): array {
    $stmt = $conn->prepare(
        "SELECT g.id, g.owner_id, g.name, g.description, g.approval_status, g.created_at,
                owner.full_name AS created_by, COUNT(DISTINCT gm.user_id) AS members_count
         FROM `groups` g
         JOIN group_members access ON access.group_id = g.id AND access.user_id = ?
         LEFT JOIN group_members gm ON gm.group_id = g.id
         LEFT JOIN users owner ON owner.id = g.owner_id
         WHERE g.approval_status = 'approved'
         GROUP BY g.id, g.owner_id, g.name, g.description, g.approval_status, g.created_at, owner.full_name
         ORDER BY g.id DESC"
    );
    if (!$stmt) groupsRespond(500, ["success" => false, "message" => "Could not load groups."]);
    $stmt->bind_param("i", $userId);
    $stmt->execute();
    $result = $stmt->get_result();
    $groups = [];
    while ($group = $result->fetch_assoc()) {
        $groupId = (int)$group["id"];
        $members = [];
        $memberStmt = $conn->prepare(
            "SELECT u.id, u.full_name AS fullName, u.email FROM group_members gm
             JOIN users u ON u.id = gm.user_id WHERE gm.group_id = ? AND u.approval_status = 'approved' ORDER BY u.full_name"
        );
        if ($memberStmt) {
            $memberStmt->bind_param("i", $groupId);
            $memberStmt->execute();
            $memberResult = $memberStmt->get_result();
            while ($member = $memberResult->fetch_assoc()) $members[] = $member;
        }
        $groups[] = [
            "id" => $groupId,
            "ownerId" => $group["owner_id"] === null ? null : (int)$group["owner_id"],
            "name" => $group["name"],
            "description" => $group["description"],
            "approvalStatus" => $group["approval_status"],
            "createdAt" => $group["created_at"],
            "createdBy" => $group["created_by"] ?: "Group member",
            "members" => $members,
            "membersCount" => (int)$group["members_count"]
        ];
    }
    return $groups;
}

function createGroup(mysqli $conn, int $userId, string $name, string $description, array $memberIds = []): array {
    $name = trim(preg_replace('/\s+/', ' ', $name));
    if (mb_strlen($name) < 3 || mb_strlen($name) > 120 || mb_strlen($description) > 1000) {
        groupsRespond(400, ["success" => false, "message" => "Group name must be 3–120 characters and description at most 1000 characters."]);
    }
    $memberIds = array_values(array_unique(array_filter(array_map("intval", $memberIds), fn($id) => $id > 0 && $id !== $userId)));
    $conn->begin_transaction();
    try {
        $stmt = $conn->prepare("INSERT INTO `groups` (name, description, approval_status, owner_id) VALUES (?, ?, 'approved', ?)");
        if (!$stmt) throw new RuntimeException("Could not prepare group creation.");
        $stmt->bind_param("ssi", $name, $description, $userId);
        if (!$stmt->execute()) throw new RuntimeException("Could not save the group.");
        $groupId = (int)$conn->insert_id;
        $memberStmt = $conn->prepare("INSERT INTO group_members (group_id, user_id) VALUES (?, ?)");
        if (!$memberStmt) throw new RuntimeException("Could not add the group creator.");
        $memberStmt->bind_param("ii", $groupId, $userId);
        if (!$memberStmt->execute()) throw new RuntimeException("Could not add the group creator.");
        foreach ($memberIds as $memberId) {
            $check = $conn->prepare("SELECT id FROM users WHERE id = ? AND role = 'student' AND approval_status = 'approved'");
            if (!$check) throw new RuntimeException("Could not verify an invited user.");
            $check->bind_param("i", $memberId);
            $check->execute();
            if (!$check->get_result()->fetch_assoc()) continue;
            $memberStmt->bind_param("ii", $groupId, $memberId);
            if (!$memberStmt->execute()) throw new RuntimeException("Could not add an invited member.");
        }
        $conn->commit();
        return ["id" => $groupId];
    } catch (Throwable $error) {
        $conn->rollback();
        groupsRespond(500, ["success" => false, "message" => $error->getMessage()]);
    }
}

if ($method === "GET") groupsRespond(200, ["success" => true, "groups" => fetchUserGroups($conn, $userId)]);

if ($method === "POST") {
    $action = $input["action"] ?? "create";
    if ($action === "import_legacy") {
        $legacyGroups = $input["groups"] ?? [];
        if (!is_array($legacyGroups)) groupsRespond(400, ["success" => false, "message" => "Invalid group import."]);
        $imported = 0;
        foreach ($legacyGroups as $group) {
            if (!is_array($group) || empty($group["name"])) continue;
            $legacyName = trim((string)$group["name"]);
            $existing = $conn->prepare("SELECT g.id FROM `groups` g JOIN group_members gm ON gm.group_id = g.id WHERE gm.user_id = ? AND LOWER(g.name) = LOWER(?) LIMIT 1");
            if ($existing) {
                $existing->bind_param("is", $userId, $legacyName);
                $existing->execute();
                if ($existing->get_result()->fetch_assoc()) continue;
            }
            $ids = [];
            $byName = $conn->prepare("SELECT id FROM users WHERE full_name = ? AND role = 'student' AND approval_status = 'approved' LIMIT 1");
            foreach (($group["members"] ?? []) as $memberName) {
                if (!$byName) break;
                $memberName = trim((string)$memberName);
                if ($memberName === "") continue;
                $byName->bind_param("s", $memberName);
                $byName->execute();
                if ($member = $byName->get_result()->fetch_assoc()) $ids[] = (int)$member["id"];
            }
            createGroup($conn, $userId, $legacyName, (string)($group["description"] ?? ""), $ids);
            $imported++;
        }
        groupsRespond(200, ["success" => true, "imported" => $imported, "groups" => fetchUserGroups($conn, $userId)]);
    }
    if ($action === "add_members") {
        $groupId = (int)($input["group_id"] ?? 0);
        $memberIds = $input["member_ids"] ?? [];
        if ($groupId < 1 || !is_array($memberIds)) groupsRespond(400, ["success" => false, "message" => "Select a group and members."]);
        $access = $conn->prepare("SELECT id FROM group_members WHERE group_id = ? AND user_id = ?");
        $access->bind_param("ii", $groupId, $userId);
        $access->execute();
        if (!$access->get_result()->fetch_assoc()) groupsRespond(403, ["success" => false, "message" => "You are not a member of this group."]);
        $insert = $conn->prepare("INSERT IGNORE INTO group_members (group_id, user_id) SELECT ?, id FROM users WHERE id = ? AND role = 'student' AND approval_status = 'approved'");
        if (!$insert) groupsRespond(500, ["success" => false, "message" => "Could not prepare member update."]);
        foreach ($memberIds as $memberId) {
            $memberId = (int)$memberId;
            $insert->bind_param("ii", $groupId, $memberId);
            $insert->execute();
        }
        groupsRespond(200, ["success" => true, "groups" => fetchUserGroups($conn, $userId)]);
    }
    $name = (string)($input["name"] ?? $input["group_name"] ?? "");
    $description = (string)($input["description"] ?? "");
    $created = createGroup($conn, $userId, $name, $description, $input["member_ids"] ?? []);
    groupsRespond(201, ["success" => true, "message" => "Group created.", "groups" => fetchUserGroups($conn, $userId), "groupId" => $created["id"]]);
}

if ($method === "DELETE") {
    $groupId = (int)($_GET["id"] ?? $input["id"] ?? 0);
    $stmt = $conn->prepare("DELETE FROM `groups` WHERE id = ? AND owner_id = ?");
    if (!$stmt) groupsRespond(500, ["success" => false, "message" => "Could not prepare group deletion."]);
    $stmt->bind_param("ii", $groupId, $userId);
    $stmt->execute();
    if ($stmt->affected_rows < 1) groupsRespond(404, ["success" => false, "message" => "Group not found or you are not its owner."]);
    groupsRespond(200, ["success" => true]);
}

groupsRespond(405, ["success" => false, "message" => "Method not allowed."]);
