package live.krikbuzz.security;

import java.security.Principal;

public record UserPrincipal(Long id, String email, String name, String role) implements Principal {
    @Override
    public String getName() {
        return email;
    }

    public boolean isAdmin() {
        return "admin".equalsIgnoreCase(role);
    }
}
