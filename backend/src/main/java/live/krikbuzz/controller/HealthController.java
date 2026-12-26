package live.krikbuzz.controller;

import live.krikbuzz.websocket.EventBroadcaster;
import live.krikbuzz.websocket.MatchWebSocketHandler;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class HealthController {

    private final MatchWebSocketHandler wsHandler;
    private final EventBroadcaster eventBroadcaster;
    private final String instanceId;

    public HealthController(
            MatchWebSocketHandler wsHandler,
            EventBroadcaster eventBroadcaster,
            @Value("${app.instance-id:backend-1}") String instanceId) {
        this.wsHandler = wsHandler;
        this.eventBroadcaster = eventBroadcaster;
        this.instanceId = instanceId;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", "ok");
        res.put("instance", instanceId);
        res.put("redisPubSub", eventBroadcaster.isRedisEnabled());
        res.put("connectedClients", wsHandler.getTotalConnectedCount());
        return res;
    }
}
