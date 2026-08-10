package com.saferoam.anomaly.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.saferoam.anomaly.config.ApiKeyInterceptor;
import com.saferoam.anomaly.config.WebMvcConfig;
import com.saferoam.anomaly.dto.DetectRequest;
import com.saferoam.anomaly.engine.ModelRegistryService;
import com.saferoam.anomaly.engine.PlatformDetectionService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(PlatformController.class)
@Import({WebMvcConfig.class, ApiKeyInterceptor.class})
public class PlatformControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private PlatformDetectionService detectionService;

    @MockBean
    private ModelRegistryService registryService;
    
    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void testUnauthorizedRequest() throws Exception {
        mockMvc.perform(get("/v1/health"))
                .andExpect(status().isUnauthorized());
    }
}
