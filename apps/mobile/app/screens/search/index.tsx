/*
This file is part of the Notesnook project (https://notesnook.com/)
Copyright (C) 2023 Streetwriters (Private) Limited
This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
*/

import {
  FilteredSelector,
  Item,
  Note,
  VirtualizedGrouping
} from "@notesnook/core";
import { strings } from "@notesnook/intl";
import React, { useEffect, useRef, useState, forwardRef, useImperativeHandle } from "react";
import { DatabaseLogger, db } from "../../common/database";
import List from "../../components/list";
import SelectionHeader from "../../components/selection-header";
import { useNavigationFocus } from "../../hooks/use-navigation-focus";
import { ToastManager, eSubscribeEvent } from "../../services/event-manager";
import { NavigationProps } from "../../services/navigation";
import useNavigationStore from "../../stores/use-navigation-store";
import { eGroupOptionsUpdated, eOnRefreshSearch } from "../../utils/events";
import { SearchBar } from "./search-bar";
import { View, Text, TouchableOpacity, FlatList, Animated, StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useThemeColors } from "@notesnook/theme";
import { AppFontSize, DefaultAppStyles } from "../../utils/styles";

const STORAGE_KEY = "recent_searches";
const MAX_ITEMS = 10;

// ---------- RecentSearches Component ----------
type RecentSearchesHandle = { addSearch: (query: string) => void; };
type RecentSearchesProps = { onSelect: (query: string) => void; isInputEmpty: boolean; };

const RecentSearches = forwardRef<RecentSearchesHandle, RecentSearchesProps>(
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

    return (
      <Animated.View style={{ padding: DefaultAppStyles.GAP, opacity: fadeAnim }}>
        {recent.length > 0 && (
          <>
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
          </>
        )}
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

// ---------- Search Screen ----------
export const Search = ({ route, navigation }: NavigationProps<"Search">) => {
  const [results, setResults] = useState<VirtualizedGrouping<Item>>();
  const [loading, setLoading] = useState(false);
  const [searchStatus, setSearchStatus] = useState<string>();
  const currentQuery = useRef<string>(undefined);
  const timer = useRef<NodeJS.Timeout>(undefined);

  const [inputValue, setInputValue] = useState("");
  const recentSearchRef = useRef<RecentSearchesHandle>(null);

  useNavigationFocus(navigation, {
    onFocus: (prev) => {
      useNavigationStore.getState().setFocusedRouteId(route.name);
      return !prev?.current;
    },
    onBlur: () => false,
  });

  const onSearch = React.useCallback(
    async (query?: string) => {
      currentQuery.current = query;
      setInputValue(query || "");

      if (!query) {
        setResults(undefined);
        setLoading(false);
        setSearchStatus(undefined);
        return;
      }

      // Add to recent searches
      recentSearchRef.current?.addSearch(query);

      try {
        setLoading(true);
        let results: VirtualizedGrouping<Item> | undefined;
        const groupOptions = db.settings.getGroupOptions("search");

        switch (route.params.type) {
          case "note":
            results = await db.lookup.notesWithHighlighting(
              query,
              route.params.items as FilteredSelector<Note>,
              groupOptions
            );
            break;
          case "notebook":
            results = await db.lookup.notebooks(query).sorted(groupOptions);
            break;
          case "tag":
            results = await db.lookup.tags(query).sorted(groupOptions);
            break;
          case "reminder":
            results = await db.lookup.reminders(query).sorted(groupOptions);
            break;
          case "trash":
            results = await db.lookup.trash(query).sorted(groupOptions);
            break;
          case "attachment":
            results = await db.lookup.attachments(query).sorted(groupOptions);
            break;
          default:
            results = undefined;
        }

        if (currentQuery.current !== query) return;

        if (!results) {
          setSearchStatus(strings.noResultsFound(query));
          setLoading(false);
          return;
        }

        await results.item(0);
        if (currentQuery.current !== query) return;

        setResults(results);
        setSearchStatus(results.placeholders?.length === 0 ? strings.noResultsFound(query) : undefined);
        setLoading(false);
      } catch (e) {
        ToastManager.error(e as Error);
        DatabaseLogger.error(e);
      }
    },
    [route.params.items, route.params.type]
  );

  useEffect(() => {
    const onRefreshSearch = (type: string) => {
      if (type === undefined || type === route.params?.type) {
        onSearch(currentQuery.current);
      }
    };

    const subs = [
      eSubscribeEvent(eGroupOptionsUpdated, (groupType) => {
        if (groupType === "search") onSearch(currentQuery.current);
      }),
      eSubscribeEvent(eOnRefreshSearch, onRefreshSearch)
    ];

    return () => subs.forEach((sub) => sub?.unsubscribe());
  }, [onSearch, route.params.type]);

  return (
    <>
      <SearchBar
        onChangeText={(query) => {
          clearTimeout(timer.current);
          timer.current = setTimeout(() => onSearch(query), 500);
        }}
        loading={loading}
      />

      <RecentSearches
        ref={recentSearchRef}
        onSelect={(query) => onSearch(query)}
        isInputEmpty={inputValue === ""}
      />

      <List
        data={results}
        dataType={route.params?.type}
        renderedInRoute={route.name}
        loading={loading}
        placeholder={{
          title: route.name,
          paragraph: searchStatus || strings.searchInRoute(route.params?.title),
          loading: strings.searchingFor(currentQuery.current as string),
        }}
      />

      <SelectionHeader
        id={route.name}
        items={results}
        type={route.params?.type}
        renderedInRoute={route.name}
      />
    </>
  );
};

export default Search;