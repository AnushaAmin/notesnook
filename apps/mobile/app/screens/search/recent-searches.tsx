import React, { useEffect, useState, useRef, forwardRef, useImperativeHandle } from "react";
import { View, Text, TouchableOpacity, FlatList, StyleSheet, Animated } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useThemeColors } from "@notesnook/theme";
import { AppFontSize, DefaultAppStyles } from "../../utils/styles";

const STORAGE_KEY = "recent_searches";
const MAX_ITEMS = 10;

type RecentSearchesHandle = {
  addSearch: (query: string) => void;
};

type RecentSearchesProps = {
  onSelect: (query: string) => void;
  isInputEmpty: boolean;
};

export const RecentSearches = forwardRef<RecentSearchesHandle, RecentSearchesProps>(
  ({ onSelect, isInputEmpty }, ref) => {
    const [recent, setRecent] = useState<string[]>([]);
    const { colors } = useThemeColors();
    const fadeAnim = useRef(new Animated.Value(1)).current;

    // Animate visibility
    useEffect(() => {
      Animated.timing(fadeAnim, {
        toValue: isInputEmpty ? 1 : 0,
        duration: 300,
        useNativeDriver: true,
      }).start();
    }, [isInputEmpty]);

    const loadRecent = async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (stored) setRecent(JSON.parse(stored));
      } catch (e) {
        console.log("Error loading recent searches:", e);
      }
    };

    const addSearch = async (query: string) => {
      if (!query) return;
      try {
        let updated = [query, ...recent.filter((q) => q !== query)];
        if (updated.length > MAX_ITEMS) updated = updated.slice(0, MAX_ITEMS);
        setRecent(updated);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch (e) {
        console.log("Error adding recent search:", e);
      }
    };

    const deleteSearch = async (query: string) => {
      try {
        const updated = recent.filter((q) => q !== query);
        setRecent(updated);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch (e) {
        console.log("Error deleting recent search:", e);
      }
    };

    const clearAll = async () => {
      setRecent([]);
      try {
        await AsyncStorage.removeItem(STORAGE_KEY);
      } catch (e) {
        console.log("Error clearing recent searches:", e);
      }
    };

    useImperativeHandle(ref, () => ({ addSearch }));

    useEffect(() => {
      loadRecent();
    }, []);

    if (recent.length === 0) return null;

    return (
      <Animated.View style={{ padding: DefaultAppStyles.GAP, opacity: fadeAnim }}>
        <View style={styles.header}>
          <Text style={{ color: colors.primary.paragraph, fontWeight: "bold" }}>
            Recent Searches
          </Text>
          <TouchableOpacity onPress={clearAll}>
            <Text style={{ color: colors.primary.action }}>Clear All</Text>
          </TouchableOpacity>
        </View>

        <FlatList
          data={recent}
          keyExtractor={(item) => item}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <TouchableOpacity onPress={() => onSelect(item)} style={{ flex: 1 }}>
                <Text style={{ color: colors.primary.paragraph }}>{item}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => deleteSearch(item)}>
                <Text style={{ color: colors.primary.action, marginLeft: 10 }}>X</Text>
              </TouchableOpacity>
            </View>
          )}
        />
      </Animated.View>
    );
  }
);

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: DefaultAppStyles.GAP_SMALL,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    borderBottomWidth: 0.5,
    borderColor: "#ccc",
  },
});